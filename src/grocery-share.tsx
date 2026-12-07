import { useRef, useState } from 'react'
import { AppDialog } from './app-dialog'
import { groceryListMessage, groceryMessageHeading } from './grocery-list-format'
import { useGroceryEmailStatus } from './grocery-email-data'
import type { GrocerySnapshot } from './grocery-types'

type EmailResult = { notice: string; sent?: boolean; uncertain?: boolean }
const uncertainNotice = 'Gmail did not confirm the send. Check Gmail Sent before sending again.'

export function GroceryShare({ list, close }: { list: GrocerySnapshot; close: () => void }) {
  const [includeChecked, setIncludeChecked] = useState(false)
  const [selected, setSelected] = useState('')
  const [busy, setBusy] = useState(false)
  const [results, setResults] = useState<Record<string, EmailResult>>({})
  const [notice, setNotice] = useState('')
  const attempts = useRef(new Map<string, string>())
  const preview = useRef<HTMLTextAreaElement>(null)
  const { status: email, failed: emailUnavailable } = useGroceryEmailStatus()
  const { items, revision } = list
  const message = groceryListMessage(items, includeChecked)
  const hasCheckedItems = items.some(item => item.done)
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'
  const available = email?.recipients ?? (email?.recipient ? [email.recipient] : [])
  const choice = (selected === 'all' && available.length > 1) || available.includes(selected)
    ? selected : email?.recipient ?? available[0] ?? ''
  const recipients = choice === 'all' ? available : choice ? [choice] : []
  const key = JSON.stringify([includeChecked, recipients])
  const result = results[key]

  async function share() {
    if (!message || busy || !canShare) return
    setNotice('')
    setBusy(true)
    try {
      await navigator.share({ text: message })
    } catch (problem) {
      if (!(problem instanceof Error && problem.name === 'AbortError')) {
        setNotice('The share menu couldn’t open. Copy the list and paste it into a message.')
      }
    } finally {
      setBusy(false)
    }
  }

  async function copy() {
    if (!message || busy) return
    setNotice('')
    setBusy(true)
    try {
      await navigator.clipboard.writeText(message)
      setNotice('Grocery list copied.')
    } catch {
      preview.current?.focus()
      preview.current?.select()
      setNotice('The grocery list is selected and ready to copy.')
    } finally {
      setBusy(false)
    }
  }

  function openDraft() {
    if (!message || busy) return
    const to = recipients.map(address => encodeURIComponent(address).replace('%40', '@')).join(',')
    const body = encodeURIComponent(message.replace(/\n/g, '\r\n'))
    window.location.assign('mailto:' + to + '?subject=' + encodeURIComponent(groceryMessageHeading) + '&body=' + body)
  }

  async function sendEmail() {
    if (!message || busy || !email?.connected || !recipients.length || result?.sent) return
    const id = attempts.current.get(key) ?? crypto.randomUUID()
    attempts.current.set(key, id)
    const report = (next: EmailResult) => setResults(current => ({ ...current, [key]: next }))
    setNotice('')
    report({ notice: result?.uncertain ? 'Checking the email send…' : 'Sending the grocery list…' })
    setBusy(true)
    try {
      const response = await fetch('/api/grocery-email', {
        method: 'POST', signal: AbortSignal.timeout(28_000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, revision, includeChecked, recipients }),
      })
      const data = await response.json()
      if (response.ok && data?.sent === true) {
        report({ sent: true, notice: 'Grocery list sent to ' + recipients.join(' and ') + '.' })
      } else if (!data?.uncertain && (response.status < 500 || data?.retrySafe) && typeof data?.error === 'string') {
        attempts.current.delete(key)
        report({ notice: data.error })
      } else {
        report({ notice: data?.uncertain ? data.error : uncertainNotice, uncertain: true })
      }
    } catch {
      report({ notice: uncertainNotice, uncertain: true })
    } finally { setBusy(false) }
  }

  return <AppDialog labelledBy="grocery-share-title" close={close} busy={busy}>
    <div className="grocery-share">
      <h2 id="grocery-share-title">Share grocery list</h2>
      {available.length > 1 ? <label>Email recipient
        <select value={choice} disabled={busy} onChange={event => {
          setSelected(event.target.value)
          setNotice('')
        }}>
          {available.map(address => <option key={address} value={address}>{address}</option>)}
          <option value="all">{available.length === 2 ? 'Both addresses' : 'All saved addresses'}</option>
        </select>
      </label> : choice && <p className="widget-meta">Email recipient · {choice}</p>}
      {email?.configured && !email.connected && <p className="widget-meta">Connect Gmail in Settings for direct sending.</p>}
      {emailUnavailable && <p className="widget-meta">Direct email is unavailable. You can open a draft.</p>}
      {hasCheckedItems && <label className="grocery-share-option">
        <input type="checkbox" checked={includeChecked} disabled={busy} onChange={event => {
          setIncludeChecked(event.target.checked)
          setNotice('')
        }} />
        Include checked-off items
      </label>}
      {message ? <label>Message preview<textarea ref={preview} value={message} readOnly rows={8} /></label>
        : <p className="widget-meta">There are no unchecked items to share.</p>}
      {(notice || result?.notice) && <p className="widget-meta" role="status">{notice || result?.notice}</p>}
      <div className="dialog-actions">
        <button className="quiet" type="button" disabled={busy} onClick={close}>Close</button>
        <button className="quiet" type="button" disabled={busy || !message} onClick={copy}>Copy list</button>
        {canShare && <button className="quiet" type="button" disabled={busy || !message} onClick={share}>Open share menu</button>}
        <button className={email?.connected ? 'quiet' : 'primary'} type="button" disabled={busy || !message} onClick={openDraft}>Open email draft</button>
        {email?.connected && <button className="primary" type="button" disabled={busy || !message || !recipients.length || result?.sent}
          onClick={() => void sendEmail()}>{result?.uncertain ? 'Check send result' : 'Send email'}</button>}
      </div>
    </div>
  </AppDialog>
}
