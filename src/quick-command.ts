import { dateKey, shift } from './family'
import { dateString, timeString } from './household-types'
import type { TodoDetails } from './household-types'

type Command = { kind: 'grocery' | 'chore' | 'note' | 'event' | 'task'; text: string } & TodoDetails
const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
export const quickTaskList = 'family-quick-tasks'

function readTime(value?: string) {
  if (!value) return undefined
  const match = /^(\d{1,2})(?::(\d{2}))?\s*([ap]m)?$/i.exec(value)
  if (!match) return undefined
  const hour = Number(match[1])
  if (match[3] && (hour < 1 || hour > 12)) return undefined
  const hours = match[3] ? hour % 12 + (match[3].toLowerCase() === 'pm' ? 12 : 0) : hour
  const time = String(hours).padStart(2, '0') + ':' + (match[2] ?? '00')
  return timeString(time) ? time : undefined
}

export function parseQuickCommand(spoken: string, now: Date): Command | undefined {
  const words = spoken.trim().replace(/\b([ap])\.?\s*m\.?(?=\s|$)/gi, '$1m').replace(/[.!?]+$/, '').trim()
  const grocery = /^add\s+(.+?)\s+to\s+(?:my\s+|the\s+|shared\s+)?grocer(?:ies|y list)$/i.exec(words)
  if (grocery) return { kind: 'grocery', text: grocery[1].trim() }
  const match = /^(remind me to|(?:add|create) (?:a )?(?:task|to-do|chore|event|note)(?: called)?)[\s:]+(.+)$/i.exec(words)
  if (!match) return undefined
  const prefix = match[1].toLowerCase()
  const kind = prefix.includes('chore') ? 'chore' : prefix.includes('event') ? 'event' : prefix.includes('note') ? 'note' : 'task'
  const text = match[2].trim()
  if (kind !== 'task') return { kind, text }
  const due = /^(.*?)\s+(?:by |on )?(?:(next) )?(today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{4}-\d{2}-\d{2})(?:\s+(?:at\s+)?(\d{1,2}(?::\d{2})?\s*(?:[ap]m)?))?$/i.exec(text)
  if (!due?.[1].trim()) return { kind, text }
  const day = due[3].toLowerCase()
  const weekday = weekdays.indexOf(day)
  const offset = weekday >= 0 ? (weekday - now.getDay() + 7) % 7 || (due[2] ? 7 : 0) : day === 'tomorrow' ? 1 : 0
  if (weekday < 0 && day !== 'today' && day !== 'tomorrow' && !dateString(day)) return { kind, text }
  const dueTime = readTime(due[4]?.trim())
  if (due[4] && !dueTime) return { kind, text }
  return { kind, text: due[1].trim(), due: dateString(day) ? day : dateKey(shift(now, offset)), dueTime }
}
