import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { accountKinds, isDebt } from './finance-accounts-types'
import type { AccountLedger, FinanceAccount } from './finance-accounts-types'
import { LoadingStatus } from './loading-status'

type AccountsRequest = <T>(path: string, method?: string, body?: object, token?: string) => Promise<T>
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export function FinanceAccounts({ token, day, request }: { token: string; day: string; request: AccountsRequest }) {
  const [ledger, setLedger] = useState<AccountLedger>()
  const [editing, setEditing] = useState<FinanceAccount>()
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let current = true
    void request<AccountLedger>('/accounts', 'GET', undefined, token).then(next => {
      if (current) setLedger(next)
    }, () => { if (current) setError('Could not load accounts. Try again.') })
    return () => { current = false }
  }, [request, token])

  async function perform(path: string, body?: object, success = '') {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await request<AccountLedger & { warning?: string; url?: string }>(
        '/accounts' + path, body ? 'POST' : 'GET', body, token)
      if (result.url) {
        setLink(result.url)
        setLedger(current => current && { ...current, pending: true })
      } else {
        setLedger(result)
        setLink('')
        setNotice(result.warning ?? success)
      }
      return true
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not update accounts.')
      return false
    } finally { setBusy(false) }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const amount = String(data.get('balance') ?? '')
    if (!/^-?\d+(?:\.\d{1,2})?$/.test(amount)) { setError('Enter a balance with up to two decimal places.'); return }
    const balance = Math.round(Number(amount) * 100)
    void perform('', { action: 'save', id: editing?.id ?? crypto.randomUUID(), version: editing?.version ?? 0,
      name: data.get('name'), institution: data.get('institution'), kind: data.get('kind'), balance, date: data.get('date') },
    'Account saved.').then(saved => { if (saved) { form.reset(); setEditing(undefined) } })
  }

  const sandbox = new Set(ledger?.connections.filter(item => item.sandbox).map(item => item.id))
  const tracked = ledger?.accounts.filter(account => !account.connection || !sandbox.has(account.connection)) ?? []
  const netWorth = tracked.reduce((sum, account) => sum + (account.balance ?? 0) * (isDebt(account.kind) ? -1 : 1), 0)
  const missing = tracked.filter(account => account.balance === null).length

  return <>
    <h2>Accounts</h2>
    {error && <p className="event-error" role="alert">{error}</p>}
    {notice && <p className="feed-status" role="status">{notice}</p>}
    {!ledger ? error ? <button className="quiet" type="button" disabled={busy} onClick={() => void perform('')}>Retry</button>
      : <LoadingStatus label="Loading accounts…" /> : <>
      <dl className="bill-totals">
        <div className="household-tile"><dt>Tracked net worth</dt><dd>{tracked.some(account => account.balance !== null) ? money.format(netWorth / 100) : '—'}</dd></div>
      </dl>
      {missing > 0 && <p className="widget-meta">{missing} {missing === 1 ? 'account is' : 'accounts are'} missing a USD balance and excluded from the total.</p>}
      <ul className="household-items">{ledger.accounts.map(account => <li className="household-tile" key={account.id}>
        <div>
          <strong>{account.name} · {account.balance === null ? 'Balance unavailable' : money.format(account.balance / 100)}</strong>
          <p className="widget-meta">{account.institution} · {account.kind} · {account.connection
            ? (sandbox.has(account.connection) ? 'Plaid Sandbox' : 'Plaid') + ' · Retrieved ' + account.date
            : 'Manual · As of ' + account.date}</p>
        </div>
        {!account.connection && <div className="view-picker">
          <button className="quiet" type="button" disabled={busy} onClick={() => setEditing(account)}>Edit</button>
          <button className="quiet" type="button" disabled={busy} onClick={() => {
            if (window.confirm('Remove ' + account.name + ' from Finances?')) {
              void perform('', { action: 'delete', id: account.id, version: account.version }, 'Account removed.')
                .then(saved => { if (saved && editing?.id === account.id) setEditing(undefined) })
            }
          }}>Remove</button>
        </div>}
      </li>)}</ul>
      <h2>{editing ? 'Edit manual account' : 'Add a manual account'}</h2>
      <form className="household-form" onSubmit={save} key={editing?.id ?? 'new-account'}>
        <label>Institution<input name="institution" maxLength={100} required defaultValue={editing?.institution} /></label>
        <label>Account nickname<input name="name" maxLength={100} required defaultValue={editing?.name} /></label>
        <label>Type<select name="kind" defaultValue={editing?.kind}>{accountKinds.map(kind => <option key={kind}>{kind}</option>)}</select></label>
        <label>Balance (USD)<input name="balance" type="number" step="0.01" min="-1000000000" max="1000000000" required
          defaultValue={editing?.balance != null ? (editing.balance / 100).toFixed(2) : undefined} /></label>
        <label>Balance date<input name="date" type="date" required defaultValue={editing?.date ?? day} /></label>
        <button type="submit" className="primary" disabled={busy}>{editing ? 'Save account' : 'Add account'}</button>
        {editing && <button type="button" className="quiet" onClick={() => setEditing(undefined)} disabled={busy}>Cancel</button>}
      </form>
      <p className="widget-meta">For loans and cards, enter the amount owed as a positive number.</p>
      <h2>Bank and investment connections</h2>
      {ledger.connector ? <>
        <p className="widget-meta">Plaid uses its Transactions or Investments connection to retrieve balances. Family Board saves balances and account labels. After sign-in, return here, unlock Finances, and choose Finish connection.</p>
        <div className="view-picker">
          {link && <a href={link} target="_blank" rel="noreferrer">Open Plaid sign-in</a>}
          {ledger.pending ? <>
            <button className="primary" type="button" disabled={busy} onClick={() => void perform('/finish', {}, 'Account connection added.')}>Finish connection</button>
            <button className="quiet" type="button" disabled={busy} onClick={() => void perform('/cancel', {})}>Cancel setup</button>
          </> : <>
            <button className="primary" type="button" disabled={busy} onClick={() => void perform('/link', { product: 'transactions' })}>Connect a bank</button>
            <button className="quiet" type="button" disabled={busy} onClick={() => void perform('/link', { product: 'investments' })}>Connect investments</button>
          </>}
        </div>
      </> : <p className="widget-meta">Plaid linking requires connector setup on the Family Board PC. You can enter any account manually.</p>}
      {ledger.connections.length > 0 && <p className="widget-meta">Plaid balances may be cached by the provider. Sandbox balances are excluded from net worth.</p>}
      <ul className="household-items">{ledger.connections.map(connection => <li key={connection.id} className="household-tile">
        <strong>{connection.institution}{connection.sandbox ? ' · Sandbox' : ''}</strong>
        {connection.manageable && <div className="view-picker">
          <button className="quiet" type="button" disabled={busy} onClick={() => void perform('/refresh', { id: connection.id }, 'Balances retrieved.')}>Refresh balances</button>
          <button className="quiet" type="button" disabled={busy} onClick={() => {
            if (window.confirm('Disconnect ' + connection.institution + ' and remove its imported accounts?')) {
              void perform('/disconnect', { id: connection.id }, 'Connection removed.')
            }
          }}>Disconnect</button>
        </div>}
      </li>)}</ul>
      <button className="quiet" type="button" disabled={busy} onClick={() => void perform('')}>Reload accounts</button>
      {busy && <LoadingStatus label="Updating accounts…" />}
    </>}
  </>
}
