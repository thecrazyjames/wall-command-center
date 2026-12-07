import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { billKinds } from './bill-types'
import type { Bill, BillChange, Bills } from './bill-types'
import { dateKey, shift } from './family'
import { LoadingStatus } from './loading-status'
import { FinanceAccounts } from './finance-accounts'

type Status = { configured: boolean; canSetup: boolean }
type Session = { token: string; expiresAt: number; bills: Bills }
type Action = BillChange extends infer T ? T extends { revision: number } ? Omit<T, 'revision'> : never : never

async function request<T>(path: string, method = 'GET', body?: object, token?: string): Promise<T> {
  const response = await fetch('/api/bills' + path, {
    method, signal: AbortSignal.timeout(path.startsWith('/accounts/') ? 40_000 : 8_000), cache: 'no-store',
    headers: { ...(body && { 'Content-Type': 'application/json' }), ...(token && { Authorization: 'Bearer ' + token }) },
    ...(body && { body: JSON.stringify(body) }),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) throw Object.assign(new Error(data?.error ?? 'Finances is unavailable. Try again.'), { status: response.status, bills: data?.bills as Bills | undefined })
  return data as T
}

function cents(value: FormDataEntryValue | null) {
  const amount = String(value ?? '').trim()
  if (!/^\d+(?:\.\d{1,2})?$/.test(amount)) return NaN
  return Math.round(Number(amount) * 100)
}
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const money = (amount: number) => currency.format(amount / 100)
const dateLabel = (date: string) => new Date(date + 'T12:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

export function FinancesPage({ today }: { today: Date }) {
  const [status, setStatus] = useState<Status>()
  const [attempt, setAttempt] = useState(0)
  const [bills, setBills] = useState<Bills>()
  const [accessToken, setAccessToken] = useState('')
  const [view, setView] = useState<'Accounts' | 'Bills'>('Accounts')
  const [editing, setEditing] = useState<Bill>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const session = useRef<Session | undefined>(undefined)
  const mounted = useRef(false)
  const expiration = useRef<number | undefined>(undefined)

  const lock = useCallback((reason = '') => {
    const token = session.current?.token
    session.current = undefined
    window.clearTimeout(expiration.current)
    if (mounted.current) {
      setBills(undefined)
      setAccessToken('')
      setEditing(undefined)
      setNotice('')
      setError(reason)
    }
    if (token) void request('/lock', 'POST', {}, token).catch(() => {})
  }, [])

  useEffect(() => {
    mounted.current = true
    let active = true
    void request<Status>('/status').then(next => { if (active) setStatus(next) },
      () => { if (active) setError('Could not check Finances. Try again.') })
    const onHide = () => { if (document.hidden && session.current) lock() }
    document.addEventListener('visibilitychange', onHide)
    return () => {
      active = false
      mounted.current = false
      document.removeEventListener('visibilitychange', onHide)
      lock()
    }
  }, [attempt, lock])

  async function unlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!status || busy) return
    const form = event.currentTarget
    const data = new FormData(form)
    const pin = String(data.get('pin') ?? '')
    if (!status.configured && pin !== data.get('confirm')) { setError('The PINs must match.'); return }
    form.reset()
    setBusy(true)
    setError('')
    try {
      if (!status.configured) {
        const next = await request<Status>('/setup', 'POST', { pin })
        if (mounted.current) setStatus(next)
      }
      const next = await request<Session>('/unlock', 'POST', { pin })
      if (!mounted.current || document.hidden) {
        void request('/lock', 'POST', {}, next.token).catch(() => {})
        return
      }
      session.current = next
      setBills(next.bills)
      setAccessToken(next.token)
      expiration.current = window.setTimeout(() => lock('Finances locked after 15 minutes.'), Math.max(0, next.expiresAt - Date.now()))
    } catch (problem) {
      if (mounted.current) {
        if ((problem as { status?: number }).status === 409) setStatus({ ...status, configured: true })
        setError(problem instanceof Error ? problem.message : 'Could not unlock Finances.')
      }
    } finally { if (mounted.current) setBusy(false) }
  }

  async function update(action: Action, message: string) {
    const token = session.current?.token
    if (!token || !bills || busy) return false
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const next = await request<Bills>('', 'PUT', { ...action, revision: bills.revision }, token)
      if (session.current?.token !== token) return false
      setBills(next)
      setNotice(message)
      return true
    } catch (problem) {
      if (session.current?.token !== token) return false
      const { status, bills: fresh } = problem as { status?: number; bills?: Bills }
      if (status === 401) lock('Finances has locked. Enter your PIN to reopen it.')
      else {
        if (fresh) {
          setBills(fresh)
          setEditing(undefined)
        }
        setError(problem instanceof Error ? problem.message : 'Could not save changes.')
      }
      return false
    } finally { if (mounted.current) setBusy(false) }
  }

  function saveBill(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const title = String(data.get('title') ?? '').trim()
    const amount = cents(data.get('amount'))
    const kind = String(data.get('kind')) as Bill['kind']
    if (!title || !Number.isFinite(amount) || !billKinds.includes(kind)) { setError('Enter a name and an amount with up to 2 decimal places.'); return }
    const item: Bill = { id: editing?.id ?? crypto.randomUUID(), title, amount, kind, due: String(data.get('due')), paid: editing?.paid ?? false }
    void update({ action: 'save', item }, title + ' saved.').then(saved => {
      if (saved) { form.reset(); setEditing(undefined) }
    })
  }

  const feedback = <>
    {error && <p role="alert" className="event-error">{error}</p>}
    {notice && <p role="status" className="feed-status">{notice}</p>}
  </>
  const permitEntry = status && (status.configured || status.canSetup)
  if (!bills) return <section className="app-panel household-panel bills-page" aria-labelledby="bills-title">
    <h1 id="bills-title">Finances</h1>
    <p className="widget-meta">Accounts, net worth, and bills.</p>
    {permitEntry ? <form key={String(status.configured)} className="household-form" onSubmit={unlock}>
      <label>{status.configured ? 'Bills PIN' : 'Create bills PIN'}<input type="password" name="pin" pattern="[0-9]{6,12}"
        inputMode="numeric" autoComplete={status.configured ? 'current-password' : 'new-password'} minLength={6} maxLength={12} required disabled={busy} /></label>
      {!status.configured && <label>Confirm bills PIN<input type="password" name="confirm" pattern="[0-9]{6,12}"
        inputMode="numeric" autoComplete="new-password" minLength={6} maxLength={12} required disabled={busy} /></label>}
      <button type="submit" className="primary" disabled={busy}>{busy ? 'Unlocking…' : status.configured ? 'Unlock Finances' : 'Set PIN and unlock'}</button>
    </form> : status ? <p>Set up your PIN in Finances on the wall PC first.</p> : error ?
      <button type="button" className="quiet" onClick={() => { setError(''); setAttempt(value => value + 1) }}>Retry</button> :
      <LoadingStatus label="Checking PIN setup…" />}
    {status && !status.configured && status.canSetup && <p className="widget-meta">Use 6 to 12 digits.</p>}
    {feedback}
  </section>

  const day = dateKey(today)
  const month = day.slice(0, 7)
  const items = [...bills.items].sort((a, b) => a.due.localeCompare(b.due))
  const monthItems = items.filter(item => item.due.startsWith(month))
  const planned = monthItems.reduce((sum, item) => sum + item.amount, 0)
  const unpaid = monthItems.reduce((sum, item) => sum + (item.paid ? 0 : item.amount), 0)
  return <section className="app-panel household-panel bills-page" aria-labelledby="bills-title">
    <div className="widget-heading"><h1 id="bills-title">Finances</h1><button type="button" className="quiet" onClick={() => lock()}>Lock Finances</button></div>
    <div className="view-picker" aria-label="Finances views">
      {(['Accounts', 'Bills'] as const).map(item => <button key={item} type="button" className="quiet"
        aria-pressed={view === item} onClick={() => setView(item)}>{item}</button>)}
    </div>
    {view === 'Accounts' && accessToken && <FinanceAccounts token={accessToken} day={day} request={request} />}
    {view === 'Bills' && <>
    {busy && <LoadingStatus label="Updating bills…" />}
    <h2>{today.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
    <dl className="bill-totals">
      <div className="household-tile"><dt>Monthly budget</dt><dd>{money(bills.budget)}</dd></div>
      <div className="household-tile"><dt>Scheduled</dt><dd>{money(planned)}</dd></div>
      <div className="household-tile"><dt>Unpaid this month</dt><dd>{money(unpaid)}</dd></div>
      <div className="household-tile"><dt>{planned > bills.budget ? 'Over budget' : 'Budget remaining'}</dt><dd>{money(Math.abs(bills.budget - planned))}</dd></div>
    </dl>
    <form className="household-form" key={'budget-' + bills.budget} onSubmit={event => {
      event.preventDefault()
      const budget = cents(new FormData(event.currentTarget).get('budget'))
      if (!Number.isFinite(budget)) { setError('Enter a budget with up to 2 decimal places.'); return }
      void update({ action: 'budget', budget }, 'Monthly budget saved.')
    }}>
      <label>Monthly budget (USD)<input name="budget" type="number" min="0" max="1000000" step="0.01" defaultValue={(bills.budget / 100).toFixed(2)} required disabled={busy} /></label>
      <button type="submit" className="quiet" disabled={busy}>Save budget</button>
      {bills.budget > 0 && <button type="button" className="quiet" disabled={busy}
        onClick={() => void update({ action: 'budget', budget: 0 }, 'Monthly budget cleared.')}>Clear budget</button>}
    </form>
    <h2>{editing ? 'Edit entry' : 'Add a bill or renewal'}</h2>
    <form key={editing?.id ?? 'new'} className="household-form" onSubmit={saveBill}>
      <label>Bill or renewal name<input name="title" maxLength={120} defaultValue={editing?.title} required disabled={busy} /></label>
      <label>Type<select name="kind" defaultValue={editing?.kind ?? 'Bill'} disabled={busy}>{billKinds.map(kind => <option key={kind}>{kind}</option>)}</select></label>
      <label>Due date<input name="due" type="date" defaultValue={editing?.due ?? day} required disabled={busy} /></label>
      <label>Amount (USD)<input name="amount" type="number" min="0" max="1000000" step="0.01" defaultValue={editing ? (editing.amount / 100).toFixed(2) : undefined} required disabled={busy} /></label>
      <button type="submit" className="primary" disabled={busy}>{editing ? 'Save entry' : 'Add entry'}</button>
      {editing && <button type="button" className="quiet" onClick={() => setEditing(undefined)} disabled={busy}>Cancel</button>}
    </form>
    {feedback}
    {!items.length && <p className="widget-meta">No bills or renewals yet.</p>}
    <ul className="household-items">{items.map(item => <li className="household-tile" key={item.id}>
      <div><strong>{item.title} · {money(item.amount)}</strong><p className="widget-meta">
        {item.kind} · {item.paid ? 'Paid' : item.due < day ? 'Overdue' : item.due <= dateKey(shift(today, 7)) ? 'Due soon' : 'Due'} · {dateLabel(item.due)}
      </p></div>
      <div className="view-picker">
        <button type="button" className="quiet" disabled={busy} aria-label={(item.paid ? 'Mark unpaid ' : 'Mark paid ') + item.title}
          onClick={() => void update({ action: 'paid', id: item.id, paid: !item.paid }, item.title + (item.paid ? ' marked unpaid.' : ' marked paid.'))}>
          {item.paid ? 'Mark unpaid' : 'Mark paid'}
        </button>
        <button type="button" className="quiet" disabled={busy} aria-label={'Edit ' + item.title} onClick={() => setEditing(item)}>Edit</button>
        <button type="button" className="quiet" disabled={busy} aria-label={'Remove ' + item.title} onClick={() => {
          void update({ action: 'delete', id: item.id }, item.title + ' removed.').then(removed => {
            if (removed && editing?.id === item.id) setEditing(undefined)
          })
        }}>Remove</button>
      </div>
    </li>)}</ul>
    </>}
  </section>
}
