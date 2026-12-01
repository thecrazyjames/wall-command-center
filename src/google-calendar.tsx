import { useState } from 'react'
import type { useGoogleCalendarStatus } from './calendar'

export function GoogleCalendarSettings({ status, failed, result }: ReturnType<typeof useGoogleCalendarStatus> & { result: string | null }) {
  const [connecting, setConnecting] = useState(false)
  const [error, setError] = useState('')

  async function connect() {
    setConnecting(true)
    setError('')
    try {
      const response = await fetch('/api/google-calendar/connect', { method: 'POST' })
      const data = await response.json()
      if (!response.ok || !data.url) throw new Error(data.error || 'Google sign-in could not start. Try again.')
      window.location.assign(data.url)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in could not start. Try again.')
      setConnecting(false)
    }
  }

  const message = failed ? 'Could not check Google Calendar. Reload Family Board to try again.'
    : !status ? 'Checking Google Calendar…'
    : status.connected ? 'Connected. New events are saved to your shared Google calendar.'
    : status.configured ? 'Connect the Google account that owns your shared calendar.'
    : 'Add your Google OAuth credentials and shared calendar ID to .env.local on the PC, then restart Family Board.'
  const resultError = result === 'calendar' ? 'Google could not verify calendar ownership. Check the calendar ID, enable the Google Calendar API, and sign in as the calendar owner.'
    : result === 'error' ? 'Google sign-in did not finish. Try again and grant calendar access.' : ''

  return <fieldset className="theme-options">
    <legend>Google Calendar</legend>
    <p className="widget-meta settings-note" role="status">{message}</p>
    {status?.configured && !status.connected && (status.canConnectHere
      ? <button className="primary" type="button" disabled={connecting} onClick={connect}>{connecting ? 'Opening Google…' : 'Connect Google Calendar'}</button>
      : <p className="widget-meta settings-note">To sign in, open Family Board using 127.0.0.1 on the PC that runs it, then go to Settings.</p>)}
    {(error || resultError) && <p className="widget-meta settings-note" role="alert">{error || resultError}</p>}
  </fieldset>
}
