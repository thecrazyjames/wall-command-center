import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { Household } from './household-data'
import { todoKey } from './household-types'
import type { ChecklistTemplate, HouseholdChange, TodoList } from './household-types'
import { AppDialog } from './app-dialog'
import { DeleteRecord } from './delete-record'
import { AppearancePicker } from './appearance-picker'

export function ChecklistTemplates({ household, source, cancel, openList }: {
  household: Household; source?: TodoList; cancel: () => void; openList: (id: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [editor, setEditor] = useState<{ template: ChecklistTemplate; expected: number; mode: 'edit' | 'delete' }>()
  const draft = useRef<{ template: string; id: string; changes: HouseholdChange[] } | undefined>(undefined)

  async function run(action: () => Promise<string>) {
    if (busy || !household.ready) return
    setBusy(true)
    setError('')
    setNotice('')
    try { setNotice(await action()) }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'Could not save the checklist. Try again.') }
    finally { setBusy(false) }
  }

  function save(event: FormEvent<HTMLFormElement>, source: TodoList) {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('template') ?? '').trim()
    if (!name) return
    void run(async () => {
      const tasks = source.items.map(({ text, assignee, appearance }) => ({ text, assignee, appearance }))
      await household.change([{ group: 'templates', key: source.id, value: { id: source.id, name, tasks } }])
      cancel()
      return name + ' saved as a template.'
    })
  }

  function start(template: ChecklistTemplate) {
    void run(async () => {
      if (draft.current?.template !== template.id) {
        const id = crypto.randomUUID()
        const changes: HouseholdChange[] = [{ group: 'todoLists', key: id, expected: 0, value: { id, name: template.name } }]
        for (const task of template.tasks) {
          const value = { ...task, id: crypto.randomUUID(), done: false }
          changes.push({ group: 'todoItems', key: todoKey(id, value.id), expected: 0, value })
        }
        draft.current = { id, template: template.id, changes }
      }
      const copy = draft.current
      if (!household.record('todoLists', copy.id)) await household.change(copy.changes)
      draft.current = undefined
      openList(copy.id)
      return 'Started a fresh ' + template.name + ' checklist.'
    })
  }

  function open(template: ChecklistTemplate, mode: 'edit' | 'delete') {
    setError('')
    setEditor({ template, expected: household.version('templates', template.id), mode })
  }

  function update(value: ChecklistTemplate | null) {
    if (!editor) return
    void run(async () => {
      await household.change([{ group: 'templates', key: editor.template.id, expected: editor.expected, value }])
      setEditor(undefined)
      return value ? 'Template saved.' : 'Template deleted.'
    })
  }

  return <details className="household-panel" open={source ? true : undefined}>
    <summary>Checklist templates</summary>
    {source && <form key={source.id} className="household-form" onSubmit={event => save(event, source)}>
      <label>Template name<input name="template" maxLength={60} required defaultValue={household.record('templates', source.id)?.name ?? source.name} disabled={busy} /></label>
      <button type="submit" className="primary" disabled={busy}>Save template</button>
      <button type="button" className="quiet" disabled={busy} onClick={cancel}>Cancel</button>
    </form>}
    {household.templates.length ? <ul className="household-items">{household.templates.map(template => <li className="household-tile" key={template.id}>
      <div><strong>{template.name}</strong><p className="widget-meta">{template.tasks.length} {template.tasks.length === 1 ? 'task' : 'tasks'}</p></div>
      <div className="view-picker">
        <button type="button" className="primary" aria-label={'Start ' + template.name + ' checklist'} disabled={busy} onClick={() => start(template)}>Start checklist</button>
        <button type="button" className="quiet" aria-label={'Edit template ' + template.name} disabled={busy} onClick={() => open(template, 'edit')}>Edit</button>
        <button type="button" className="quiet" aria-label={'Delete template ' + template.name} disabled={busy} onClick={() => open(template, 'delete')}>Delete</button>
      </div>
    </li>)}</ul> : !source && <p className="widget-meta">Use Save as template in a list’s options to reuse its tasks.</p>}
    {notice && <p role="status" className="feed-status">{notice}</p>}
    {error && !editor && <p role="alert" className="event-error">{error}</p>}
    {editor?.mode === 'edit' && <TemplateEditor initial={editor.template} household={household} busy={busy} error={error}
      close={() => { setEditor(undefined); setError('') }} save={update} />}
    {editor?.mode === 'delete' && <DeleteRecord title="template" busy={busy} error={error}
      close={() => { setEditor(undefined); setError('') }} remove={() => update(null)}>
      “{editor.template.name}” will be removed from saved templates.
    </DeleteRecord>}
  </details>
}

function TemplateEditor({ initial, household, busy, error, close, save }: {
  initial: ChecklistTemplate; household: Household; busy: boolean; error: string
  close: () => void; save: (template: ChecklistTemplate) => void
}) {
  const [tasks, setTasks] = useState(() => initial.tasks.map(task => ({ key: crypto.randomUUID(), task })))
  function update(key: string, patch: Partial<ChecklistTemplate['tasks'][number]>) {
    setTasks(current => current.map(entry => entry.key === key ? { key, task: { ...entry.task, ...patch } } : entry))
  }
  return <AppDialog labelledBy="edit-template-title" close={close} busy={busy}>
    <form onSubmit={event => {
      event.preventDefault()
      const name = String(new FormData(event.currentTarget).get('name') ?? '').trim()
      const updated = tasks.map(({ task }) => ({ ...task, text: task.text.trim() }))
      if (name && updated.length && updated.every(task => task.text)) save({ ...initial, name, tasks: updated })
    }}>
      <h2 id="edit-template-title">Edit checklist template</h2>
      <label>Template name<input name="name" required maxLength={60} defaultValue={initial.name} autoFocus /></label>
      {tasks.map(({ key, task }, index) => <fieldset key={key} className="household-tile template-task" disabled={busy}>
        <legend>Task {index + 1}</legend>
        <label>Task name<input value={task.text} onChange={event => update(key, { text: event.target.value })} required maxLength={160} /></label>
        <label>Assigned to<select value={task.assignee ?? ''} onChange={event => update(key, { assignee: event.target.value || undefined })}>
          <option value="">Unassigned</option>
          {task.assignee && !household.profiles.some(profile => profile.id === task.assignee) &&
            <option value={task.assignee}>Saved profile</option>}
          {household.profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
        </select></label>
        <AppearancePicker value={task.appearance} change={appearance => update(key, { appearance })} forTask />
        <button type="button" className="quiet" disabled={tasks.length === 1} aria-label={'Remove task ' + (index + 1)}
          onClick={() => setTasks(current => current.filter(entry => entry.key !== key))}>Remove task</button>
      </fieldset>)}
      <button type="button" className="quiet" disabled={busy || tasks.length >= 100}
        onClick={() => setTasks(current => [...current, { key: crypto.randomUUID(), task: { text: '' } }])}>Add task</button>
      {error && <p role="alert" className="event-error">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="quiet" disabled={busy} onClick={close}>Cancel</button>
        <button type="submit" className="primary" disabled={busy}>Save template</button>
      </div>
    </form>
  </AppDialog>
}
