import { useState } from 'react'
import type { useNotes } from './grocery-data'
import { LoadingStatus } from './loading-status'
import { EditListEntry } from './edit-list-entry'
import type { GroceryItem } from './grocery-types'

export function FamilyNotes({ notes, onAdd }: { notes: ReturnType<typeof useNotes>; onAdd: () => void }) {
  const [pending, setPending] = useState<string[]>([])
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<GroceryItem>()

  async function remove(id: string) {
    setError('')
    setPending(current => [...current, id])
    try {
      await notes.change('DELETE', '/' + id)
    } catch {
      setError('Could not remove the note. Try again.')
    } finally {
      setPending(current => current.filter(item => item !== id))
    }
  }

  return <section className="grocery-list" aria-labelledby="family-notes-title">
    <div className="widget-heading">
      <h2 id="family-notes-title" tabIndex={-1}>Family notes</h2>
      <button className="quiet" type="button" onClick={onAdd}>＋ Add family note</button>
    </div>
    <NotesList notes={notes} edit={setEditing} remove={id => void remove(id)} pending={pending} />
    {editing && <EditListEntry item={editing} change={notes.change} close={() => setEditing(undefined)} />}
    {error && <p className="event-error" role="alert">{error}</p>}
  </section>
}

export function NotesList({ notes, edit, remove, pending = [] }: {
  notes: ReturnType<typeof useNotes>; edit?: (item: GroceryItem) => void; remove?: (id: string) => void; pending?: string[]
}) {
  const items = notes.list?.items ?? []
  const recent = remove ? items : items.slice(-3)
  return <>
    {notes.offline && <p className="widget-meta" role="status">{notes.list ? 'Showing the last synced notes.' : 'Family notes are unavailable.'}</p>}
    {!notes.list && !notes.offline && <LoadingStatus label="Loading family notes…" />}
    {pending.length > 0 && <LoadingStatus label="Removing note…" />}
    {notes.list && (recent.length ? <ul className="family-notes">
      {[...recent].reverse().map(note => <li key={note.id}>
        <p>{note.text}</p>
        {(edit || remove) && <div className="family-note-actions">
          {edit && <button className="quiet" type="button" disabled={pending.includes(note.id)} aria-label={'Edit note: ' + note.text}
            onClick={() => edit(note)}>Edit</button>}
          {remove && <button className="quiet icon" type="button" disabled={pending.includes(note.id)} aria-label={'Remove note: ' + note.text}
            onClick={() => remove(note.id)}>×</button>}
        </div>}
      </li>)}
    </ul> : <p className="widget-meta">No family notes yet.</p>)}
  </>
}
