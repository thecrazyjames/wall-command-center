import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'

export type Todo = { id: string; text: string; done: boolean }
export type TodoList = { id: string; name: string; items: Todo[] }

export function Checklist({ list, onToggle, onRemove }: {
  list: TodoList; onToggle: (itemId: string) => void; onRemove?: (itemId: string) => void
}) {
  return list.items.length ? <ul className="todo-items">
    {list.items.map(item => <li key={item.id}>
      <label className={item.done ? 'todo-complete' : undefined}>
        <input type="checkbox" checked={item.done} onChange={() => onToggle(item.id)} />
        <span>{item.text}</span>
      </label>
      {onRemove && <button className="quiet icon" aria-label={'Remove ' + item.text} onClick={() => onRemove(item.id)}>×</button>}
    </li>)}
  </ul> : <p className="widget-meta">No tasks yet.</p>
}

const tones = ['amber', 'coral', 'green', 'blue', 'violet']
const listAnchor = (id: string) => 'todo-list-' + id

export function TodoPage({ lists, activeId, select, update, toggle, pinned, setPinned }: {
  lists: TodoList[]; activeId: string | null; select: (id: string) => void
  update: (change: (lists: TodoList[]) => TodoList[]) => void
  toggle: (listId: string, itemId: string) => void
  pinned: (id: string) => boolean; setPinned: (id: string, value: boolean) => void
}) {
  const [editing, setEditing] = useState<string | null>(null)

  useEffect(() => {
    if (activeId) document.getElementById(listAnchor(activeId))?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activeId])

  function saveName(event: FormEvent<HTMLFormElement>, list?: TodoList) {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('name')).trim()
    if (!name) return
    if (list) {
      update(previous => previous.map(item => item.id === list.id ? { ...item, name } : item))
    } else {
      const id = crypto.randomUUID()
      update(previous => [...previous, { id, name, items: [] }])
      select(id)
    }
    setEditing(null)
  }

  function addTask(event: FormEvent<HTMLFormElement>, listId: string) {
    event.preventDefault()
    const text = String(new FormData(event.currentTarget).get('task')).trim()
    if (!text) return
    const item = { id: crypto.randomUUID(), text, done: false }
    update(previous => previous.map(list => list.id === listId ? { ...list, items: [...list.items, item] } : list))
    event.currentTarget.reset()
  }

  function nameForm(list?: TodoList) {
    return <form className="list-name-form" onSubmit={event => saveName(event, list)}>
      <label>List name<input autoFocus name="name" required maxLength={60} defaultValue={list?.name ?? ''} /></label>
      <div className="view-picker">
        <button className="primary" type="submit">Save list</button>
        <button className="quiet" type="button" onClick={() => setEditing(null)}>Cancel</button>
      </div>
    </form>
  }

  return <section className="app-panel todo-page">
    <div className="widget-heading">
      <h1>To-dos</h1>
      <button className="primary" onClick={() => setEditing('new')}>＋ New list</button>
    </div>
    {editing === 'new' && nameForm()}
    <div className="organizer-grid">
      {lists.map((list, index) => {
        const completed = list.items.filter(item => item.done).length
        return <section className={'organizer-card tone-' + tones[index % tones.length]} key={list.id}
          id={listAnchor(list.id)} aria-labelledby={listAnchor(list.id) + '-name'}>
          <div className="organizer-card-title">
            <h2 id={listAnchor(list.id) + '-name'}>{list.name}</h2>
            <span className="organizer-count">{completed}/{list.items.length}</span>
          </div>
          <Checklist list={list} onToggle={id => toggle(list.id, id)} onRemove={id => {
            update(previous => previous.map(item => item.id === list.id ? { ...item, items: item.items.filter(task => task.id !== id) } : item))
          }} />
          <form className="list-task-form" onSubmit={event => addTask(event, list.id)}>
            <label>New task<input aria-label={'New task in ' + list.name} name="task" required maxLength={160} /></label>
            <button className="primary" type="submit">Add task</button>
          </form>
          <details className="list-options" open={editing === list.id || undefined}>
            <summary>List options</summary>
            {editing === list.id ? nameForm(list) : <div className="view-picker">
              <button className="quiet" aria-pressed={pinned(list.id)} onClick={() => setPinned(list.id, !pinned(list.id))}>
                {pinned(list.id) ? 'Remove from Home' : 'Show on Home'}
              </button>
              <button className="quiet" onClick={() => setEditing(list.id)}>Rename</button>
              <button className="delete" onClick={() => {
                if (!window.confirm('Delete the list “' + list.name + '” and its tasks?')) return
                setPinned(list.id, false)
                update(previous => previous.filter(item => item.id !== list.id))
              }}>Delete list</button>
            </div>}
          </details>
        </section>
      })}
    </div>
    {!lists.length && !editing && <p className="widget-meta">Create a list to get started.</p>}
  </section>
}
