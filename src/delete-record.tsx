import type { ReactNode } from 'react'
import { AppDialog } from './app-dialog'

export function DeleteRecord({ title, children, busy, error, close, remove }: {
  title: string; children: ReactNode; busy: boolean; error?: string; close: () => void; remove: () => void
}) {
  return <AppDialog labelledBy="record-delete-title" describedBy="record-delete-details" role="alertdialog" close={close} busy={busy}>
    <form onSubmit={event => { event.preventDefault(); if (!busy) remove() }}>
      <h2 id="record-delete-title">Delete {title}?</h2>
      <p id="record-delete-details">{children}</p>
      {error && <p className="event-error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button className="quiet" type="button" autoFocus disabled={busy} onClick={close}>Cancel</button>
        <button className="delete confirm-delete" type="submit" disabled={busy}>{busy ? 'Deleting…' : 'Delete ' + title}</button>
      </div>
    </form>
  </AppDialog>
}
