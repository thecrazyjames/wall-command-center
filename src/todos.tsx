import { useEffect, useRef, useState } from 'react'
import type { FormEvent, PointerEvent, ReactNode } from 'react'
import type { Profile, Todo, TodoList } from './household-types'
import { todoKey } from './household-types'
import type { TodoActions } from './todo-actions'
import type { Household } from './household-data'
import { TaskDetailsFields } from './todo-planning'
import { readTaskDetails, taskSummary } from './todo-details'
import { ChecklistTemplates } from './checklist-templates'
import { AppDialog } from './app-dialog'
import { LoadingStatus } from './loading-status'
import { AppearanceFields, AppearanceIcon } from './appearance-picker'

type ChecklistOrder = { controls: (item: Todo) => ReactNode; selected?: string; dragged?: string; target?: string }

export function Checklist({ list, onToggle, onRemove, onEdit, disabled, describe, order }: {
  list: TodoList; onToggle: (itemId: string) => void; onRemove?: (itemId: string) => void
  onEdit?: (item: Todo) => void; disabled?: (itemId: string) => boolean; describe?: (item: Todo) => string; order?: ChecklistOrder
}) {
  return list.items.length ? <ul className="todo-items">
    {list.items.map(item => {
      const summary = describe?.(item)
      return <li key={item.id} data-order-task={order ? item.id : undefined}
        data-order-state={order?.dragged === item.id ? 'dragging' : order?.target === item.id ? 'target' : order?.selected === item.id ? 'selected' : undefined}>
        <label className={item.done ? 'todo-complete' : undefined} data-appearance={item.appearance?.style}>
          <input type="checkbox" aria-label={item.text} checked={item.done} disabled={disabled?.(item.id)} onChange={() => onToggle(item.id)} />
          <span><AppearanceIcon appearance={item.appearance} />{item.text}{summary && <small className="task-meta">{summary}</small>}</span>
        </label>
        {onEdit && <button className="quiet todo-task-edit" aria-label={'Edit ' + item.text} disabled={disabled?.(item.id)} onClick={() => onEdit(item)}>Edit</button>}
        {onRemove && <button className="quiet icon" aria-label={'Remove ' + item.text} disabled={disabled?.(item.id)} onClick={() => onRemove(item.id)}>×</button>}
        {order?.controls(item)}
      </li>
    })}
  </ul> : <p className="widget-meta">No tasks yet.</p>
}

const tones = ['amber', 'coral', 'green', 'blue', 'violet']
const listAnchor = (id: string) => 'todo-list-' + id

type TaskDrag = { id: string; pointer: number; x: number; y: number; version: number; root: HTMLElement; active: boolean }

function ReorderChecklist({ list, todos, describe }: { list: TodoList; todos: TodoActions; describe: (item: Todo) => string }) {
  const [selected, select] = useState<string>()
  const [dragged, setDragged] = useState<string>()
  const [target, setTarget] = useState<string>()
  const drag = useRef<TaskDrag | null>(null)
  const version = todos.version('todoOrders', list.id)
  const busy = todos.busy(list.id)
  const current = list.items.find(item => item.id === selected) ?? list.items[0]
  const index = list.items.indexOf(current)
  const help = listAnchor(list.id) + '-order-help'

  function move(id: string, next: string, expected = version) {
    const order = list.items.map(item => item.id)
    const from = order.indexOf(id)
    const to = order.indexOf(next)
    if (busy || from < 0 || to < 0 || from === to) return
    order.splice(from, 1)
    order.splice(to, 0, id)
    select(id)
    void todos.saveOrder(list.id, order, expected)
  }

  function moveBy(id: string, offset: number) {
    const from = list.items.findIndex(item => item.id === id)
    const next = list.items[from + offset]
    if (from >= 0 && next) move(id, next.id)
  }

  function start(event: PointerEvent<HTMLButtonElement>, id: string) {
    if (event.button !== 0 || !event.isPrimary || busy || drag.current) return
    const root = event.currentTarget.closest('ul')
    if (!root) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { id, pointer: event.pointerId, x: event.clientX, y: event.clientY, version, root, active: false }
  }

  function dropTarget(event: PointerEvent<HTMLButtonElement>, root: HTMLElement) {
    const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-order-task]')
    return hit?.parentElement === root ? hit.dataset.orderTask : undefined
  }

  function track(event: PointerEvent<HTMLButtonElement>) {
    const currentDrag = drag.current
    if (!currentDrag || currentDrag.pointer !== event.pointerId) return
    if (!currentDrag.active) {
      if (Math.hypot(event.clientX - currentDrag.x, event.clientY - currentDrag.y) < 7) return
      currentDrag.active = true
      setDragged(currentDrag.id)
    }
    setTarget(dropTarget(event, currentDrag.root))
  }

  function finish(event: PointerEvent<HTMLButtonElement>, commit = false) {
    const currentDrag = drag.current
    if (!currentDrag || currentDrag.pointer !== event.pointerId) return
    const next = commit && currentDrag.active ? dropTarget(event, currentDrag.root) : undefined
    drag.current = null
    setDragged(undefined)
    setTarget(undefined)
    if (next) move(currentDrag.id, next, currentDrag.version)
  }

  return <>
    <p className="widget-meta" id={help}>Drag a grip, or select a task’s grip and use the move buttons.</p>
    <div className="todo-order-toolbar" role="group" aria-label={'Move the selected task in ' + list.name}>
      <span className="widget-meta" role="status">{current.text} · {index + 1} of {list.items.length}</span>
      <div className="view-picker">
        <button className="quiet" type="button" aria-label={'Move ' + current.text + ' up'} disabled={busy || index === 0}
          onClick={() => moveBy(current.id, -1)}>↑ Move up</button>
        <button className="quiet" type="button" aria-label={'Move ' + current.text + ' down'} disabled={busy || index === list.items.length - 1}
          onClick={() => moveBy(current.id, 1)}>↓ Move down</button>
      </div>
    </div>
    <Checklist list={list} onToggle={id => todos.toggleTask(list.id, id)} describe={describe} disabled={id => todos.busy(list.id, id)}
      order={{ selected: current.id, dragged, target, controls: item => <button className="widget-grip todo-task-grip" type="button"
        aria-label={'Reorder ' + item.text} aria-describedby={help} aria-pressed={item.id === current.id}
        aria-disabled={busy} onClick={() => { if (!busy) select(item.id) }} onPointerDown={event => start(event, item.id)}
        onPointerMove={track} onPointerUp={event => finish(event, true)}
        onPointerCancel={finish} onLostPointerCapture={finish} onKeyDown={event => {
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault()
            moveBy(item.id, event.key === 'ArrowUp' ? -1 : 1)
          }
        }}><span aria-hidden="true">⠿</span></button> }} />
  </>
}

function ListNameForm({ name, busy, save, cancel }: {
  name?: string; busy: boolean; save: (name: string) => void; cancel: () => void
}) {
  return <form className="list-name-form" onSubmit={event => {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('name') ?? '').trim()
    if (name && !busy) save(name)
  }}>
    <label>List name<input autoFocus name="name" required maxLength={60} defaultValue={name ?? ''} disabled={busy} /></label>
    <div className="view-picker">
      <button className="primary" type="submit" disabled={busy}>Save list</button>
      <button className="quiet" type="button" disabled={busy} onClick={cancel}>Cancel</button>
    </div>
  </form>
}

function TodoCard({ list, tone, todos, pinned, onPin, today, profiles, onTemplate, onDelete }: {
  list: TodoList; tone: string; todos: TodoActions; pinned: boolean; onPin: (pin: boolean) => void
  today: Date; profiles: Profile[]; onTemplate: (list: TodoList) => void; onDelete: (list: TodoList) => void
}) {
  const [rename, setRename] = useState<{ name: string; version: number }>()
  const [editTask, setEditTask] = useState<{ item: Todo; version: number }>()
  const [savingTask, setSavingTask] = useState(false)
  const [reordering, setReordering] = useState(false)
  const [formCount, setFormCount] = useState(0)
  const newTask = useRef<{ id: string; text: string } | undefined>(undefined)
  const editedItem = list.items.find(item => item.id === editTask?.item.id)
  const editing = editedItem && editTask
  const listBusy = todos.busy(list.id)
  const taskBusy = listBusy || savingTask || Boolean(editing && todos.busy(list.id, editing.item.id))
  const describe = (item: Todo) => taskSummary(item, profiles, today)

  async function saveTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (taskBusy) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const text = String(fields.get('task') ?? '').trim()
    if (!text) return
    let item: Todo
    if (editing) {
      item = { id: editing.item.id, text, done: editedItem.done, ...readTaskDetails(fields) }
    } else {
      const draft = newTask.current?.text === text ? newTask.current : { id: crypto.randomUUID(), text }
      newTask.current = draft
      item = { ...draft, done: false, ...readTaskDetails(fields) }
    }
    setSavingTask(true)
    try {
      if (await todos.saveTask(list.id, item, editing ? editing.version : 0)) {
        form.reset()
        if (editing) setEditTask(undefined)
        else { newTask.current = undefined; setFormCount(count => count + 1) }
      }
    } finally { setSavingTask(false) }
  }

  return <section className={'organizer-card tone-' + tone} id={listAnchor(list.id)} aria-labelledby={listAnchor(list.id) + '-name'}>
    <div className="organizer-card-title">
      <h3 id={listAnchor(list.id) + '-name'}>{list.name}</h3>
      <span className="organizer-count">{list.items.filter(item => item.done).length}/{list.items.length}</span>
      {(list.items.length > 1 || reordering) && <button type="button" className="quiet" aria-expanded={reordering}
        aria-label={reordering ? 'Done reordering ' + list.name : 'Reorder tasks in ' + list.name} disabled={taskBusy}
        onClick={() => setReordering(value => !value)}>{reordering ? 'Done' : 'Reorder'}</button>}
    </div>
    {reordering && list.items.length > 1 ? <ReorderChecklist list={list} todos={todos} describe={describe} /> :
      <Checklist list={list} onToggle={id => todos.toggleTask(list.id, id)}
      onRemove={id => void todos.deleteTask(list.id, id)}
      onEdit={item => {
        if (!savingTask) setEditTask({ item, version: todos.version('todoItems', todoKey(list.id, item.id)) })
      }}
      describe={describe} disabled={id => todos.busy(list.id, id)} />}
    <form className={'list-task-form' + (editing ? ' list-task-form-edit' : '')} key={editing?.item.id ?? formCount} onSubmit={saveTask}>
      <label>{editing ? 'Edit task' : 'New task'}<input name="task" required maxLength={160} disabled={taskBusy}
        autoFocus={Boolean(editing)} defaultValue={editing?.item.text}
        aria-label={(editing ? 'Edit task in ' : 'New task in ') + list.name} /></label>
      <div className="view-picker">
        <button className="primary" type="submit" disabled={taskBusy}>{editing ? 'Save task' : 'Add task'}</button>
        {editing && <button className="quiet" type="button" disabled={taskBusy} onClick={() => setEditTask(undefined)}>Cancel task edit</button>}
      </div>
      <details className="list-options task-details" open={editing ? true : undefined}>
        <summary>Assign or set a deadline</summary>
        <TaskDetailsFields id={'due-' + list.id} profiles={profiles} initial={editing?.item} disabled={taskBusy} />
      </details>
      <AppearanceFields initial={editing?.item.appearance} disabled={taskBusy} forTask />
    </form>
    <details className="list-options" open={rename ? true : undefined}>
      <summary>List options</summary>
      {rename ? <ListNameForm name={rename.name} busy={listBusy} cancel={() => setRename(undefined)} save={async name => {
        if (await todos.saveList({ id: list.id, name }, rename.version)) setRename(undefined)
      }} /> : <div className="view-picker">
        <button className="quiet" aria-pressed={pinned} onClick={() => onPin(!pinned)}>{pinned ? 'Remove from Home' : 'Show on Home'}</button>
        <button className="quiet" disabled={listBusy} onClick={() => setRename({ name: list.name, version: todos.version('todoLists', list.id) })}>Rename</button>
        <button className="quiet" disabled={listBusy || !list.items.length || list.items.length > 100} onClick={() => onTemplate(list)}>Save as template</button>
        <button className="delete" type="button" disabled={listBusy || savingTask} onClick={() => onDelete(list)}>Delete list</button>
      </div>}
    </details>
  </section>
}

export function TodoPage({ todos, activeId, select, pinned, setPinned, children, today, household }: {
  todos: TodoActions; activeId: string | null; select: (id: string) => void
  pinned: (id: string) => boolean; setPinned: (id: string, value: boolean) => void; children?: ReactNode
  today: Date; household: Household
}) {
  const [draftId, setDraftId] = useState<string>()
  const [templateSource, setTemplateSource] = useState<TodoList>()
  const [deleting, setDeleting] = useState<{ id: string; name: string; version: number }>()
  const [deleteFailed, setDeleteFailed] = useState(false)
  const deleteBusy = Boolean(deleting && todos.busy(deleting.id))
  const listsHeading = useRef<HTMLHeadingElement>(null)
  const templates = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (templateSource) templates.current?.scrollIntoView({ block: 'nearest' })
  }, [templateSource])
  const active = Boolean(activeId && todos.lists.some(list => list.id === activeId))
  useEffect(() => {
    if (active && activeId) document.getElementById(listAnchor(activeId))?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activeId, active])

  function askToDelete(list: TodoList) {
    setDeleteFailed(false)
    setDeleting({ id: list.id, name: list.name, version: todos.version('todoLists', list.id) })
  }

  async function confirmDelete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!deleting || deleteBusy) return
    setDeleteFailed(false)
    if (await todos.deleteList(deleting.id, deleting.version)) {
      setPinned(deleting.id, false)
      setDeleting(undefined)
      requestAnimationFrame(() => listsHeading.current?.focus({ preventScroll: true }))
    } else setDeleteFailed(true)
  }

  return <section className="app-panel todo-page">
    <div className="widget-heading">
      <h1>To-dos</h1>
      <button className="primary" type="button" disabled={!todos.ready || Boolean(draftId)} onClick={() => setDraftId(crypto.randomUUID())}>＋ New list</button>
    </div>
    {draftId && <ListNameForm busy={todos.busy(draftId)} cancel={() => setDraftId(undefined)} save={async name => {
      if (await todos.saveList({ id: draftId, name }, 0)) { setDraftId(undefined); select(draftId) }
    }} />}
    {children}
    <div ref={templates}><ChecklistTemplates household={household} source={templateSource} cancel={() => setTemplateSource(undefined)} openList={select} /></div>
    <h2 ref={listsHeading} tabIndex={-1}>Shared lists</h2>
    {todos.error && !deleting && <p role="alert" className="event-error">{todos.error}</p>}
    {todos.updating && !deleting && <LoadingStatus label="Updating shared lists…" />}
    {todos.lists.length > 0 ? <div className="organizer-grid">
      {todos.lists.map((list, index) => <TodoCard key={list.id} list={list} tone={tones[index % tones.length]} todos={todos}
        today={today} profiles={household.profiles} onTemplate={setTemplateSource} onDelete={askToDelete}
        pinned={pinned(list.id)} onPin={value => setPinned(list.id, value)} />)}
    </div> : todos.loading ? <LoadingStatus label="Loading shared lists…" />
      : !draftId && todos.ready && <p className="widget-meta">Create a list to get started.</p>}
    {deleting && <AppDialog labelledBy="delete-list-title" describedBy="delete-list-description" role="alertdialog"
      close={() => setDeleting(undefined)} busy={deleteBusy}>
      <form onSubmit={confirmDelete}>
        <h2 id="delete-list-title">Delete list?</h2>
        <p id="delete-list-description">This removes “{deleting.name}” and its tasks from every device.</p>
        {deleteFailed && <p role="alert" className="event-error">{todos.error || 'Could not delete the list. Try again.'}</p>}
        <div className="dialog-actions">
          <button className="quiet" type="button" autoFocus disabled={deleteBusy} onClick={() => setDeleting(undefined)}>Cancel</button>
          <button className="delete confirm-delete" type="submit" disabled={deleteBusy}>{deleteBusy ? 'Deleting…' : 'Delete list'}</button>
        </div>
      </form>
    </AppDialog>}
  </section>
}
