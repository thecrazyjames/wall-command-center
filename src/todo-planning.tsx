import { dateKey } from './family'
import type { Profile, TodoDetails } from './household-types'
import type { TodoActions } from './todo-actions'
import { taskSummary } from './todo-details'
import { LoadingStatus } from './loading-status'
import { AppearanceIcon } from './appearance-picker'

export function TaskDetailsFields({ id, profiles, initial, disabled }: {
  id: string; profiles: Profile[]; initial?: TodoDetails; disabled?: boolean
}) {
  return <div className="household-form task-fields">
    <label htmlFor={id + '-owner'}>Assign to<select id={id + '-owner'} name="assignee" defaultValue={initial?.assignee ?? ''} disabled={disabled}>
      <option value="">Unassigned</option>
      {profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
    </select></label>
    <label htmlFor={id + '-due'}>Due date<input id={id + '-due'} name="due" type="date" defaultValue={initial?.due} disabled={disabled} /></label>
    <label htmlFor={id + '-time'}>Due time (with a date)<input id={id + '-time'} name="dueTime" type="time" defaultValue={initial?.dueTime} disabled={disabled} /></label>
  </div>
}

export function TodayTasks({ todos, profiles, today, open }: {
  todos: TodoActions; profiles: Profile[]; today: Date; open: (id: string) => void
}) {
  const key = dateKey(today)
  const tasks = todos.lists.flatMap(list => list.items.filter(item => !item.done && item.due && item.due <= key)
    .map(item => ({ list, item }))).sort((a, b) => a.item.due!.localeCompare(b.item.due!) ||
    (a.item.dueTime ?? '24:00').localeCompare(b.item.dueTime ?? '24:00'))
  const members = [...profiles, { id: '', name: 'Unassigned' }]
  return tasks.length ? <div className="today-tasks">
    {members.map(profile => {
      const assigned = tasks.filter(({ item }) => (profiles.some(person => person.id === item.assignee) ? item.assignee : '') === profile.id)
      if (!assigned.length) return null
      return <section key={profile.id}>
        <h3>{profile.name}</h3>
        <ul className="todo-items">{assigned.map(({ list, item }) => <li key={list.id + ':' + item.id}>
          <label data-appearance={item.appearance?.style}><input type="checkbox" aria-label={'Complete ' + item.text} checked={false} disabled={todos.busy(list.id, item.id)}
            onChange={() => todos.toggleTask(list.id, item.id)} />
            <span><AppearanceIcon appearance={item.appearance} />{item.text}<small className="task-meta">{taskSummary(item, [], today)}</small></span>
          </label>
          <button className="quiet" type="button" aria-label={'Open ' + list.name + ' for ' + item.text} onClick={() => open(list.id)}>Open</button>
        </li>)}</ul>
      </section>
    })}
  </div> : todos.loading ? <LoadingStatus label="Loading tasks…" /> : todos.ready ? <p className="widget-meta">No tasks due today.</p> : null
}
