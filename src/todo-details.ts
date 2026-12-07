import { dateKey, timeLabel } from './family'
import type { Profile, Todo, TodoDetails } from './household-types'
import { readAppearance } from './appearance'

export function readTaskDetails(data: FormData): TodoDetails {
  const assignee = String(data.get('assignee') ?? '')
  const due = String(data.get('due') ?? '')
  const dueTime = due ? String(data.get('dueTime') ?? '') : ''
  const appearance = readAppearance(data)
  return { ...(assignee && { assignee }), ...(due && { due }), ...(dueTime && { dueTime }), ...(appearance && { appearance }) }
}

export function taskSummary(item: Todo, profiles: Profile[], today: Date) {
  const person = profiles.find(profile => profile.id === item.assignee)?.name
  if (!item.due) return person ?? ''
  const key = dateKey(today)
  const day = item.due === key ? 'Today' : new Date(item.due + 'T12:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  const overdue = !item.done && (item.due < key || item.due === key && item.dueTime && item.dueTime < today.toTimeString().slice(0, 5))
  return [person, overdue && 'Overdue', day, item.dueTime && timeLabel(item.dueTime)].filter(Boolean).join(' · ')
}
