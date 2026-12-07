import { useState } from 'react'
import { useGroceryEmailStatus } from './grocery-email-data'
import { LoadingStatus } from './loading-status'

const errors: Record<string, string> = {
  'gmail-account': 'Choose the configured Gmail account and verify its email address with Google.',
  'gmail-permission': 'Allow Gmail sending on the Google consent screen.',
  'gmail-error': 'Gmail sign-in did not finish. Start again from Settings.',
}

export function GroceryEmailSettings({ result }: { result: string | null }) {
  const { status, failed } = useGroceryEmailStatus()
  const [connecting, setConnecting] = useState(false)
  const [error, setError] = useState('')

  async function connect() {
    setConnecting(true)
    setError('')
    try {
      const response = await fetch('/api/google-calendar/connect?gmail=1', { method: 'POST' })
      const data = await response.json()
      if (!response.ok || typeof data.url !== 'string') throw new Error(data.error || 'Gmail sign-in could not start.')
      window.location.assign(data.url)
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Gmail sign-in could not start.')
      setConnecting(false)
    }
  }

  const feedback = error || (result ? errors[result] : '')
  return <fieldset className="theme-options">
    <legend>Grocery email</legend>
    {failed ? <p className="widget-meta settings-note" role="status">Could not check the Gmail connection.</p>
      : !status ? <LoadingStatus label="Checking Gmail…" />
        : <p className="widget-meta settings-note" role="status">{status.connected ? 'Gmail is connected for grocery lists.'
          : status.configured ? 'Connect Gmail to send grocery lists from Family Board.'
            : 'Set FAMILY_BOARD_GROCERY_EMAIL and Google OAuth credentials on the host to enable Gmail sending.'}</p>}
    {status?.recipient && <p className="widget-meta settings-note">Gmail sender · {status.recipient}</p>}
    {status?.configured && (status.canConnectHere ? <div className="settings-window-actions">
      <button className="primary" type="button" disabled={connecting} onClick={() => void connect()}>
        {connecting ? 'Opening Google…' : status.connected ? 'Reconnect Gmail' : 'Connect Gmail'}
      </button>
      <a href="https://console.cloud.google.com/apis/library/gmail.googleapis.com" target="_blank" rel="noreferrer">Gmail API settings</a>
    </div> : !status.connected &&
      <p className="widget-meta settings-note">Open Family Board at 127.0.0.1 on the host PC to connect Gmail.</p>)}
    {feedback && <p className="event-error settings-note" role="alert">{feedback}</p>}
  </fieldset>
}
