import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { useGroceries } from './grocery-data'
import { groceryCategories, groceryCategory, groceryNameKey, isGroceryCategory } from './grocery-catalog'
import type { GroceryCatalogEntry, GroceryCategory } from './grocery-catalog'
import { maxGroceryText } from './grocery-types'
import type { GroceryItem, GrocerySnapshot } from './grocery-types'
import type { Household } from './household-data'
import type { HouseholdSnapshot } from './household-types'
import { AppDialog } from './app-dialog'
import { groupGroceries } from './grocery-list-format'
import { GroceryShare } from './grocery-share'
import { LoadingStatus } from './loading-status'
import { Checklist } from './todos'
import { EditListEntry } from './edit-list-entry'

type Groceries = ReturnType<typeof useGroceries>

function GroceryList({ groceries, onAdd }: { groceries: Groceries; onAdd: () => void }) {
  const { list, offline, change } = groceries
  const [pending, setPending] = useState<string[]>([])
  const [error, setError] = useState('')
  const [shareList, setShareList] = useState<GrocerySnapshot>()
  const [editing, setEditing] = useState<GroceryItem>()
  const items = list?.items ?? []
  const remaining = items.filter(item => !item.done).length

  async function update(id: string, done?: boolean) {
    setError('')
    setPending(current => [...current, id])
    try {
      if (done === undefined) await change('DELETE', '/' + id)
      else await change('PATCH', '/' + id, { done })
    } catch {
      setError('Could not update the grocery list. Try again.')
    } finally {
      setPending(current => current.filter(item => item !== id))
    }
  }

  return <section className="grocery-list" aria-labelledby="grocery-title">
    <div className="widget-heading">
      <div>
        <h2 id="grocery-title">Shared groceries</h2>
        {list && <p className="widget-meta">{remaining === 1 ? '1 item to buy' : `${remaining} items to buy`}</p>}
      </div>
      <div className="view-picker grocery-list-actions">
        <button className="quiet" type="button" disabled={!items.length} onClick={() => setShareList(list)}>Share list</button>
        <button className="primary" type="button" onClick={onAdd}>＋ Add grocery item</button>
      </div>
    </div>
    {offline && <p role="status" className="widget-meta">{list ? 'Connection lost. Showing the last synced list.'
      : 'The shared grocery list is unavailable.'}</p>}
    {!list && !offline && <LoadingStatus label="Loading groceries…" />}
    {pending.length > 0 && <LoadingStatus label="Updating groceries…" />}
    {list && (items.length ? groupGroceries(items).map(({ category, items: group }) =>
      <section className="grocery-department" key={category} aria-label={category + ' on shared list'}>
        <h3>{category}</h3>
        <Checklist list={{ id: category, name: category, items: group }} disabled={id => pending.includes(id)}
          onToggle={id => void update(id, !group.find(item => item.id === id)?.done)} onRemove={id => void update(id)}
          onEdit={item => setEditing(group.find(entry => entry.id === item.id))} />
      </section>
    ) : <p className="widget-meta">Add an item from the catalog or enter your own.</p>)}
    {error && <p className="event-error" role="alert">{error}</p>}
    {shareList && <GroceryShare list={shareList} close={() => setShareList(undefined)} />}
    {editing && <EditListEntry item={editing} grocery change={change} close={() => setEditing(undefined)} />}
  </section>
}

type CatalogEditor = { item: GroceryCatalogEntry; version: number } | 'new'

function CatalogItemDialog({ household, editor, department, close, saved }: {
  household: Household; editor: CatalogEditor; department: GroceryCategory | ''; close: () => void
  saved: (item: GroceryCatalogEntry | null) => void
}) {
  const original = editor === 'new' ? undefined : editor.item
  const expected = editor === 'new' ? 0 : editor.version
  const [name, setName] = useState(original?.text ?? '')
  const [selection, setSelection] = useState<GroceryCategory | ''>(original?.category ?? department)
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)
  const draftId = useRef<string | undefined>(undefined)

  async function save(id: string, value: GroceryCatalogEntry | null) {
    setSaving(true)
    setError('')
    try {
      await household.change([{ group: 'staples', key: id, value, expected }])
      saved(value)
    } catch (problem) {
      const snapshot = (problem as { snapshot?: HouseholdSnapshot }).snapshot
      const row = snapshot?.records.staples[id]
      const existing = row?.value
      if (row && (value === null ? existing === null : existing?.text === value.text && existing.category === value.category)) {
        saved(value)
      } else if (row && row.version !== expected) {
        setStale(true)
        setError('Another device changed this item. Reopen the editor to review the latest version.')
      } else {
        setError(problem instanceof Error && problem.name === 'Error' ? problem.message : 'Could not update the catalog. Try again.')
      }
    } finally {
      setSaving(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || stale || !household.ready) return
    if (confirming && original) {
      await save(original.id, null)
      return
    }
    const text = name.trim()
    if (!text) {
      setError('Enter an item name.')
      return
    }
    const id = original?.id ?? (draftId.current ??= crypto.randomUUID())
    await save(id, { id, text, category: selection || groceryCategory(text) })
  }

  return <AppDialog labelledBy="catalog-editor-title" describedBy={confirming ? 'catalog-delete-description' : undefined}
    role={confirming ? 'alertdialog' : undefined} close={close} busy={saving}>
    <form className="catalog-editor" onSubmit={submit} noValidate>
      <h2 id="catalog-editor-title">{confirming ? 'Delete catalog item?' : original ? 'Edit catalog item' : 'Add catalog item'}</h2>
      {confirming ? <p id="catalog-delete-description">“{original?.text}” will be removed from the catalog on every device.</p> : <>
        <label>Item name<input required maxLength={maxGroceryText} autoFocus disabled={saving || stale}
          value={name} onChange={event => setName(event.target.value)} /></label>
        <label>Category<select value={selection} disabled={saving || stale} onChange={event => {
          const value = event.target.value
          setSelection(isGroceryCategory(value) ? value : '')
        }}>
          <option value="">Automatic</option>
          {groceryCategories.map(category => <option key={category}>{category}</option>)}
        </select></label>
      </>}
      {error && <p className="event-error" role="alert">{error}</p>}
      {confirming ? <div className="dialog-actions" key="confirm">
        <button className="quiet" type="button" autoFocus disabled={saving} onClick={() => {
          if (stale) close()
          else { setError(''); setConfirming(false) }
        }}>Cancel</button>
        <button className="delete confirm-delete" type="submit" disabled={saving || stale}>{saving ? 'Deleting…' : 'Delete item'}</button>
      </div> : <div className="dialog-actions" key="edit">
        {original && <button className="quiet delete" type="button" disabled={saving || stale} onClick={() => {
          setError('')
          setConfirming(true)
        }}>Delete item</button>}
        <button className="quiet" type="button" disabled={saving} onClick={close}>Cancel</button>
        <button className="primary" type="submit" disabled={saving || stale}>{saving ? 'Saving…' : 'Save to catalog'}</button>
      </div>}
    </form>
  </AppDialog>
}

function GroceryCatalog({ groceries, household }: { groceries: Groceries; household: Household }) {
  const [department, setDepartment] = useState<GroceryCategory | ''>('')
  const [search, setSearch] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [managing, setManaging] = useState(false)
  const [editor, setEditor] = useState<CatalogEditor>()
  const adding = useRef(new Set<string>())
  const [pending, setPending] = useState<Set<string>>(() => new Set())
  const activeItems = new Set(groceries.list?.items.filter(item => !item.done).map(item => groceryNameKey(item.text)))
  const term = groceryNameKey(search)
  const shown = groceryCategories.flatMap(category => {
    if (department && category !== department) return []
    const items = household.catalog.filter(item => item.category === category &&
      (groceryNameKey(item.text).includes(term) || groceryNameKey(category).includes(term)))
    return items.length ? [{ category, items }] : []
  })

  async function add(name: string, category: GroceryCategory) {
    const key = groceryNameKey(name)
    if (!groceries.list || groceries.offline || activeItems.has(key) || adding.current.has(key)) return
    adding.current.add(key)
    setPending(new Set(adding.current))
    setNotice('')
    setError('')
    try {
      await groceries.change('POST', '/restock', { id: crypto.randomUUID(), text: name, category })
      setNotice(name + ' is on the shared list.')
    } catch {
      setError('Could not add ' + name + '. Try again.')
    } finally {
      adding.current.delete(key)
      setPending(new Set(adding.current))
    }
  }

  return <section className="grocery-list" aria-labelledby="grocery-catalog-title">
    <div className="widget-heading">
      <h2 id="grocery-catalog-title">Grocery catalog</h2>
      <div className="grocery-catalog-actions">
        <button className="quiet" type="button" disabled={!household.ready}
          onClick={() => setManaging(value => !value)}>{managing ? 'Done editing' : 'Manage catalog'}</button>
        <button className="primary" type="button" disabled={!household.ready} onClick={() => setEditor('new')}>＋ Add to catalog</button>
      </div>
    </div>
    <div className="household-form grocery-filters">
      <label>Search catalog<input type="search" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <label>Category<select value={department} onChange={event => {
        const value = event.target.value
        setDepartment(isGroceryCategory(value) ? value : '')
      }}>
        <option value="">All categories</option>
        {groceryCategories.map(category => <option key={category}>{category}</option>)}
      </select></label>
    </div>
    {notice && <p className="widget-meta" role="status">{notice}</p>}
    {error && <p className="event-error" role="alert">{error}</p>}
    {household.loading && <LoadingStatus label="Loading catalog changes…" />}
    {pending.size > 0 && <LoadingStatus label="Adding to shared groceries…" />}
    {!shown.length && <p className="widget-meta">No catalog items match.</p>}
    {shown.map(({ category, items }) => <section className="grocery-department" key={category} aria-label={category + ' in the catalog'}>
      <h3>{category}</h3>
      <ul className="grocery-catalog-items">{items.map(item => {
        const name = item.text
        if (managing) return <li key={item.id}>
          <button type="button" className="quiet" aria-label={'Edit ' + name}
            onClick={() => setEditor({ item, version: household.version('staples', item.id) })}>
            <span>{name}</span><span aria-hidden="true">Edit</span>
          </button>
        </li>
        const key = groceryNameKey(name)
        const listed = activeItems.has(key)
        const busy = pending.has(key)
        return <li key={item.id}><button type="button" className="quiet" aria-label={listed ? name + ' is on the shared list' : 'Add ' + name}
          disabled={listed || busy || !groceries.list || groceries.offline} onClick={() => void add(name, category)}>
          <span>{name}</span><span aria-hidden="true">{listed ? '✓' : busy ? '…' : '＋'}</span>
        </button></li>
      })}</ul>
    </section>)}
    {editor && <CatalogItemDialog household={household} editor={editor} department={department} close={() => setEditor(undefined)} saved={item => {
      setEditor(undefined)
      setError('')
      if (item) {
        setDepartment(item.category)
        setSearch(item.text)
        setNotice(item.text + ' saved to the catalog.')
      } else if (editor !== 'new') {
        setNotice(editor.item.text + ' removed from the catalog.')
      }
    }} />}
  </section>
}

export function GroceriesPage({ groceries, onAdd, household }: { groceries: Groceries; onAdd: () => void; household: Household }) {
  return <section className="app-panel groceries-page" aria-labelledby="groceries-title">
    <h1 id="groceries-title">Groceries</h1>
    <div className="grocery-page-grid">
      <GroceryList groceries={groceries} onAdd={onAdd} />
      <GroceryCatalog groceries={groceries} household={household} />
    </div>
  </section>
}
