import { useState } from 'react'
import type { FormEvent } from 'react'
import { AppDialog } from './app-dialog'
import { groceryCategories, isGroceryCategory } from './grocery-catalog'
import { maxGroceryText, maxNoteText } from './grocery-types'
import type { GroceryItem } from './grocery-types'
import type { useGroceries } from './grocery-data'

export function EditListEntry({ item, grocery, change, close }: {
  item: GroceryItem; grocery?: boolean; change: ReturnType<typeof useGroceries>['change']; close: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const text = String(fields.get('text') ?? '').trim()
    const category = fields.get('category')
    if (!text || busy) return
    setBusy(true)
    setError('')
    try {
      await change('PATCH', '/' + item.id, {
        text, category: isGroceryCategory(category) ? category : undefined,
        previous: { text: item.text, category: item.category },
      })
      close()
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not save changes. Try again.')
    } finally { setBusy(false) }
  }
  return <AppDialog labelledBy="list-entry-title" close={close} busy={busy}>
    <form onSubmit={save}>
      <h2 id="list-entry-title">Edit {grocery ? 'grocery item' : 'family note'}</h2>
      {grocery ? <>
        <label>Item name<input name="text" required autoFocus maxLength={maxGroceryText} defaultValue={item.text} /></label>
        <label>Category<select name="category" defaultValue={item.category ?? ''}>
          <option value="">Uncategorized</option>
          {groceryCategories.map(category => <option key={category}>{category}</option>)}
        </select></label>
      </> : <label>Note<textarea name="text" required autoFocus rows={5} maxLength={maxNoteText} defaultValue={item.text} /></label>}
      {error && <p className="event-error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="quiet" disabled={busy} onClick={close}>Cancel</button>
        <button type="submit" className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
      </div>
    </form>
  </AppDialog>
}
