import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { AppDialog } from './app-dialog'
import { googleEventPath, loadGoogleEvent } from './google-event'
import type { GoogleEventDetails, GoogleEventScope } from './google-event'

export function DeleteGoogleEvent({ originalId, initial, busy, onBusy, cancel, reload, onDeleted }: {
  originalId: string; initial: GoogleEventDetails; busy: boolean; onBusy: (busy: boolean) => void
  cancel: () => void; reload: () => void; onDeleted: (series: boolean) => void
}) {
  const initialScope = initial.isOccurrence ? 'occurrence' : initial.isSeries ? 'series' : 'event'
  const canChooseScope = initial.isOccurrence || (initial.isSeries && initial.id !== originalId)
  const [scope, setScope] = useState<GoogleEventScope>(initialScope)
  const [alternate, setAlternate] = useState<GoogleEventDetails>()
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const target = scope === initialScope ? initial : alternate

  useEffect(() => {
    if (scope === initialScope) return
    const controller = new AbortController()
    loadGoogleEvent(originalId, scope, AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]))
      .then(details => {
        if (scope === 'series' ? !details.isSeries : !details.isOccurrence) {
          throw new Error('The repeating event changed in Google Calendar. Reload the event to see the latest details.')
        }
        if (!controller.signal.aborted) setAlternate(details)
      })
      .catch(problem => {
        if (!controller.signal.aborted) setError(problem instanceof Error && problem.name === 'Error'
          ? problem.message : 'Could not load this part of the series. Try again.')
      })
    return () => controller.abort()
  }, [initialScope, originalId, scope])

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || conflict || !target?.canEdit) return
    setError('')
    onBusy(true)
    try {
      const response = await fetch(googleEventPath(target.id, scope), {
        method: 'DELETE',
        headers: { 'If-Match': target.etag },
        signal: AbortSignal.timeout(30_000),
      })
      const result = await response.json()
      if (!response.ok || result.deleted !== true) {
        setConflict(response.status === 412 || response.status === 428)
        setError(result.error || 'Google Calendar could not delete this event.')
        return
      }
      onDeleted(scope === 'series')
    } catch {
      setError('Could not confirm the deletion. Check your calendar before trying again.')
    } finally {
      onBusy(false)
    }
  }

  const title = target?.draft.title || initial.draft.title || 'Calendar event'
  return <AppDialog labelledBy="delete-event-title" describedBy="delete-event-description" role="alertdialog" close={cancel} busy={busy}>
    <form className="delete-event-form" onSubmit={confirm}>
      <h2 id="delete-event-title">Delete {scope === 'series' ? 'entire series' : 'event'}?</h2>
      {canChooseScope && <label>Which events to delete
        <select value={scope} disabled={busy} onChange={event => {
          setAlternate(undefined)
          setError('')
          setConflict(false)
          setScope(event.target.value === 'series' ? 'series' : 'occurrence')
        }}>
          <option value="occurrence">This event</option>
          <option value="series">Entire series</option>
        </select>
      </label>}
      <p id="delete-event-description">{scope === 'series'
        ? `All past and future occurrences of “${title}” will be removed from the Family calendar.`
        : `“${title}” will be removed from the Family calendar.`}</p>
      {target && scope !== 'series' && <p className="widget-meta">{new Intl.DateTimeFormat(undefined, { dateStyle: 'full' })
        .format(new Date(target.draft.schedule.startDate + 'T12:00:00'))}</p>}
      {target?.canEdit && <p className="widget-meta">Google Calendar will be asked to notify invited guests.</p>}
      {target && !target.canEdit && <p role="status">This event is managed in Google Calendar by its organizer.</p>}
      {!target && !error && <p role="status">Loading event details…</p>}
      {error && <p className="event-error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button className="quiet" type="button" autoFocus disabled={busy} onClick={cancel}>Cancel</button>
        {conflict && <button className="quiet" type="button" onClick={reload}>Reload event</button>}
        <button className="delete confirm-delete" type="submit" disabled={busy || conflict || !target?.canEdit}>
          {busy ? 'Deleting…' : scope === 'series' ? 'Delete series' : 'Delete event'}
        </button>
      </div>
    </form>
  </AppDialog>
}
