import { useState } from 'react'
import { LoadingStatus } from './loading-status'
import type { useGoogleCalendarStatus } from './calendar'

export function GoogleCalendarSettings({ status, failed, result }: ReturnType<typeof useGoogleCalendarStatus> & { result: string | null }) {
  const [connecting, setConnecting] = useState(false)
  const [error, setError] = useState('')

  async function connect(withDrive = false) {
    setConnecting(true)
    setError('')
    try {
      const response = await fetch('/api/google-calendar/connect' + (withDrive ? '?drive=1' : ''), { method: 'POST' })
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
    : result === 'drive-permission' ? 'Grant Google Drive read access on the Google consent screen to connect photos.'
    : result === 'drive-folder' ? 'The selected account cannot open the configured photo folder. Sign in with an account that can open it, or share the folder with that account.'
    : result === 'drive-api' ? 'The Google Drive API is disabled for this app’s Google Cloud project.'
    : result === 'drive-error' ? 'Google Drive sign-in did not finish. Start again and choose the account that can open the photo folder.'
    : result === 'error' ? 'Google sign-in did not finish. Try again and grant calendar access.' : ''

  return <fieldset className="theme-options">
    <legend>{status?.driveConfigured ? 'Google Calendar and Drive' : 'Google Calendar'}</legend>
    {!status && !failed ? <LoadingStatus label={message} /> : <p className="widget-meta settings-note" role="status">{message}</p>}
    {status?.configured && !status.connected && (status.canConnectHere
      ? <button className="primary" type="button" disabled={connecting} onClick={() => connect()}>{connecting ? 'Opening Google…' : 'Connect Google Calendar'}</button>
      : <p className="widget-meta settings-note">To sign in, open Family Board using 127.0.0.1 on the PC that runs it, then go to Settings.</p>)}
    {status?.driveConfigured && <div>
      <p className="widget-meta settings-note" role="status">{status.driveConnected
        ? 'Google Drive is connected for photos.'
        : 'Choose the Google account that can open your photo folder. Google asks for read-only Drive access. Family Board uses it to display the configured folder.'}</p>
      {status.canConnectHere
        ? <button className="quiet" type="button" disabled={connecting} onClick={() => connect(true)}>{connecting ? 'Opening Google…'
          : status.driveConnected ? 'Reconnect Google Drive photos' : 'Connect Google Drive photos'}</button>
        : !status.driveConnected && <p className="widget-meta settings-note">Connect photos from Family Board on the PC at 127.0.0.1.</p>}
    </div>}
    {(error || resultError) && <p className="widget-meta settings-note" role="alert">{error || resultError}</p>}
    {result === 'drive-api' && <a href="https://console.cloud.google.com/apis/library/drive.googleapis.com"
      target="_blank" rel="noreferrer">Open the Google Drive API settings</a>}
  </fieldset>
}
