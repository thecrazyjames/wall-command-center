import type { Appearance } from './appearance.js'

export const googleEventColors = [
  ['1', 'Lavender'], ['2', 'Sage'], ['3', 'Grape'], ['4', 'Flamingo'], ['5', 'Banana'],
  ['6', 'Tangerine'], ['7', 'Peacock'], ['8', 'Graphite'], ['9', 'Blueberry'], ['10', 'Basil'], ['11', 'Tomato'],
] as const

export type EventReminder = { method: 'popup' | 'email'; minutes: number }
export type Guest = { email: string; optional: boolean }
export type GuestUpdates = 'all' | 'externalOnly' | 'none'
export type GoogleEventScope = 'event' | 'occurrence' | 'series'

export type EventSchedule = {
  allDay: boolean
  startDate: string
  endDate: string
  startTime: string
  endTime: string
  timeZone: string
  endTimeZone: string
}

export type GoogleEventDraft = {
  title: string
  schedule: EventSchedule
  location: string
  description: string
  guests: Guest[]
  guestsCanInviteOthers: boolean
  guestsCanModify: boolean
  guestsCanSeeOtherGuests: boolean
  useDefaultReminders: boolean
  reminders: EventReminder[]
  recurrence: string[]
  transparency: 'opaque' | 'transparent'
  visibility: 'default' | 'public' | 'private' | 'confidential'
  colorId: string
  appearance?: Appearance
  assignee?: string
}

export type GoogleEventDetails = {
  id: string
  etag: string
  isOccurrence: boolean
  isSeries: boolean
  canEdit: boolean
  draft: GoogleEventDraft
  htmlLink?: string
  meetingLink?: string
  hasMeeting: boolean
  attachments: { title: string; url: string }[]
}

export type GoogleEventSave = {
  draft: GoogleEventDraft
  sendUpdates: GuestUpdates
  meeting: 'keep' | 'add' | 'remove'
}

export const googleEventsPath = '/api/google-calendar/events'

export function googleEventPath(id: string, scope?: GoogleEventScope) {
  return googleEventsPath + '/' + encodeURIComponent(id) + (scope ? '?scope=' + scope : '')
}

export async function loadGoogleEvent(id: string, scope: GoogleEventScope, signal: AbortSignal): Promise<GoogleEventDetails> {
  const response = await fetch(googleEventPath(id, scope), { signal })
  const result = await response.json() as GoogleEventDetails & { error?: string }
  if (!response.ok) throw new Error(result.error || 'Google Calendar could not load this event.')
  return result
}
