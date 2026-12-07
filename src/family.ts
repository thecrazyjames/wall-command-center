import type { Appearance } from './appearance.js'

export const people = [
  { name: 'Everyone', color: 'violet', initial: '✦' },
  { name: 'Mom', color: 'coral', initial: 'M' },
  { name: 'Dad', color: 'blue', initial: 'D' },
  { name: 'Kids', color: 'green', initial: 'K' },
] as const

export type Person = typeof people[number]['name']
export type Entry = {
  id: string; title: string; date: string; time: string; person: Person; source?: 'google'
  googleEventId?: string; colorId?: string; startsAt?: string; endsAt?: string; location?: string; appearance?: Appearance
  assignee?: string
}
export const routines = ['Morning', 'Bedtime'] as const
export type Routine = typeof routines[number]
export type Chore = { id: string; title: string; person: string; done: boolean; repeat?: 'daily' | 'weekly'; weekday?: number; completedOn?: string; routine?: Routine }

export function shift(date: Date, days: number) {
  const result = new Date(date)
  result.setDate(result.getDate() + days)
  return result
}

export function dateKey(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(part => String(part).padStart(2, '0')).join('-')
}

export function weekStart(date: Date, firstDay: 0 | 1 = 1) {
  return shift(date, -((date.getDay() - firstDay + 7) % 7))
}

export function removeSampleEvents(events: Entry[]) {
  return events.filter(event => !event.id.startsWith('sample-event-'))
}

export const sampleChores: Chore[] = [
  { id: 'sample-chore-1', title: 'Feed the dog', person: 'Kids', done: false },
  { id: 'sample-chore-2', title: 'Pack school bags', person: 'Kids', done: false },
  { id: 'sample-chore-3', title: 'Take out recycling', person: 'Dad', done: false },
  { id: 'sample-chore-4', title: 'Water the plants', person: 'Mom', done: true },
]

export function colorOf(person: Person) {
  return people.find(entry => entry.name === person)?.color
}

export function eventColorOf(event: Entry) {
  return event.colorId && /^(?:[1-9]|1[01])$/.test(event.colorId)
    ? 'google-event-color color-' + event.colorId : colorOf(event.person)
}

export function timeLabel(time: string) {
  if (!time) return 'All day'
  const [hours, minutes] = time.split(':').map(Number)
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
    .format(new Date(2000, 0, 1, hours, minutes))
}

export function nextFamilyEvent(events: Entry[], now: Date) {
  const today = dateKey(now)
  const end = dateKey(shift(now, 13))
  const upcoming = events.filter(event => event.date >= today && event.date <= end)
  const candidates = upcoming.filter(event => event.time
    ? Date.parse(event.startsAt ?? event.date + 'T' + event.time) >= now.getTime()
    : event.date > today)
  candidates.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))
  return candidates[0] ?? upcoming.find(event => event.date === today && !event.time)
}

export function choreDue(chore: Chore, date: Date) {
  return chore.repeat !== 'weekly' || chore.weekday === date.getDay()
}

export function choreDone(chore: Chore, date: Date) {
  return chore.repeat ? chore.completedOn === dateKey(date) : chore.done
}

export function repeatLabel(chore: Chore) {
  if (chore.repeat === 'daily') return 'Daily'
  if (chore.repeat === 'weekly') {
    const day = new Date(2024, 0, 7 + (chore.weekday ?? 0))
    return 'Every ' + day.toLocaleDateString(undefined, { weekday: 'long' })
  }
  return ''
}
