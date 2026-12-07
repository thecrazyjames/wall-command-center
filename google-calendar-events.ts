import { randomUUID } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import { googleEventColors } from './src/google-event.js'
import { appearanceFrom, validAppearance } from './src/appearance.js'
import { todoId } from './src/household-types.js'
import type { EventReminder, EventSchedule, GoogleEventDetails, GoogleEventDraft, Guest, GuestUpdates } from './src/google-event.js'

export type GoogleDate = { date?: string; dateTime?: string; timeZone?: string }
type GoogleAttendee = { email: string; optional?: boolean; organizer?: boolean; responseStatus?: string }
export type GoogleEvent = {
  id: string
  etag?: string
  summary?: string
  start: GoogleDate
  end: GoogleDate
  endTimeUnspecified?: boolean
  status?: string
  recurringEventId?: string
  recurrence?: string[]
  location?: string
  description?: string
  attendees?: GoogleAttendee[]
  attendeesOmitted?: boolean
  guestsCanInviteOthers?: boolean
  guestsCanModify?: boolean
  guestsCanSeeOtherGuests?: boolean
  reminders?: { useDefault: boolean; overrides?: EventReminder[] }
  transparency?: GoogleEventDraft['transparency']
  visibility?: GoogleEventDraft['visibility']
  colorId?: string
  extendedProperties?: { private?: Record<string, string | null> }
  htmlLink?: string
  hangoutLink?: string
  conferenceData?: { entryPoints?: { entryPointType: string; uri: string }[] }
  attachments?: { title?: string; fileUrl: string }[]
  eventType?: string
  locked?: boolean
  organizer?: { self?: boolean }
}

type EventPatch = Partial<Omit<GoogleEvent, 'conferenceData' | 'colorId'>> & {
  colorId?: string | null
  conferenceData?: { createRequest: { requestId: string; conferenceSolutionKey: { type: 'hangoutsMeet' } } } | null
}

export async function readEventBody(req: IncomingMessage, maxBytes = 384 * 1024): Promise<unknown> {
  const bytes: Buffer[] = []
  let length = 0
  for await (const chunk of req) {
    const buffer = Buffer.from(chunk)
    length += buffer.length
    if (length > maxBytes) return undefined
    bytes.push(buffer)
  }
  try { return JSON.parse(Buffer.concat(bytes).toString('utf8')) } catch { return undefined }
}

function safeLink(value: string | undefined, hosts?: string[]) {
  if (!value) return undefined
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' && !url.username && !url.password && (!hosts || hosts.includes(url.hostname))) return url.href
  } catch { /* Ignore unusable links from Google. */ }
  return undefined
}

export function eventAppearance(event: GoogleEvent) {
  const properties = event.extendedProperties?.private
  return appearanceFrom(properties?.familyBoardIcon, properties?.familyBoardStyle)
}

export function eventAssignee(event: GoogleEvent) {
  const assignee = event.extendedProperties?.private?.familyBoardAssignee
  return todoId(assignee) ? assignee : undefined
}

export function describeEvent(event: GoogleEvent, defaultZone: string): GoogleEventDetails {
  const timeZone = event.start.timeZone || event.end.timeZone || defaultZone
  const endTimeZone = event.end.timeZone || timeZone
  const allDay = Boolean(event.start.date)
  const wallTime = (value: GoogleDate, zone: string) => Temporal.Instant.from(value.dateTime!)
    .toZonedDateTimeISO(zone).toPlainDateTime().toString({ smallestUnit: 'minute' })
  const start = allDay ? event.start.date! + 'T09:00' : wallTime(event.start, timeZone)
  const end = allDay
    ? Temporal.PlainDate.from(event.end.date!).subtract({ days: 1 }).toString() + 'T10:00'
    : wallTime(event.end, endTimeZone)
  const effectiveEnd = !allDay && event.endTimeUnspecified && Temporal.Instant.compare(event.end.dateTime!, event.start.dateTime!) <= 0
    ? Temporal.Instant.from(event.start.dateTime!).add({ hours: 1 }).toZonedDateTimeISO(endTimeZone).toPlainDateTime().toString({ smallestUnit: 'minute' })
    : end
  const guestList = (event.attendees ?? []).filter(guest => !guest.organizer && guest.email)
  return {
    id: event.id,
    etag: event.etag ?? '',
    isOccurrence: Boolean(event.recurringEventId),
    isSeries: Boolean(event.recurrence?.length),
    canEdit: Boolean(event.etag && !event.locked && event.organizer?.self !== false &&
      (!event.eventType || event.eventType === 'default')),
    htmlLink: safeLink(event.htmlLink, ['calendar.google.com', 'www.google.com']),
    meetingLink: safeLink(event.hangoutLink ?? event.conferenceData?.entryPoints?.find(point => point.entryPointType === 'video')?.uri),
    hasMeeting: Boolean(event.hangoutLink || event.conferenceData),
    attachments: (event.attachments ?? []).flatMap(attachment => {
      const url = safeLink(attachment.fileUrl)
      return url ? [{ title: attachment.title || 'Attachment', url }] : []
    }),
    draft: {
      title: event.summary ?? '',
      schedule: { allDay, startDate: start.slice(0, 10), startTime: start.slice(11), endDate: effectiveEnd.slice(0, 10),
        endTime: effectiveEnd.slice(11), timeZone, endTimeZone: endTimeZone === timeZone ? '' : endTimeZone },
      location: event.location ?? '',
      description: event.description ?? '',
      guests: guestList.map(guest => ({ email: guest.email, optional: Boolean(guest.optional) })),
      guestsCanInviteOthers: event.guestsCanInviteOthers ?? true,
      guestsCanModify: event.guestsCanModify ?? false,
      guestsCanSeeOtherGuests: event.guestsCanSeeOtherGuests ?? true,
      useDefaultReminders: event.reminders?.useDefault ?? true,
      reminders: event.reminders?.overrides ?? [],
      recurrence: event.recurrence ?? [],
      transparency: event.transparency ?? 'opaque',
      visibility: event.visibility ?? 'default',
      colorId: event.colorId ?? '',
      appearance: eventAppearance(event),
      assignee: eventAssignee(event),
    },
  }
}

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value))
const text = (value: unknown, limit: number): value is string => typeof value === 'string' && value.length <= limit
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const dayPattern = /^\d{4}-\d{2}-\d{2}$/
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const zonePattern = /^[A-Za-z][A-Za-z0-9_+./-]{0,99}$/

function sameSchedule(a: EventSchedule, b: EventSchedule | undefined) {
  return Boolean(b && a.allDay === b.allDay && a.startDate === b.startDate && a.endDate === b.endDate &&
    (a.allDay || (a.startTime === b.startTime && a.endTime === b.endTime && a.timeZone === b.timeZone &&
      (a.endTimeZone || a.timeZone) === (b.endTimeZone || b.timeZone))))
}

function schedulePatch(schedule: EventSchedule, timeZoneRequired: boolean): Pick<GoogleEvent, 'start' | 'end'> | undefined {
  try {
    const first = Temporal.PlainDate.from(schedule.startDate)
    const last = Temporal.PlainDate.from(schedule.endDate)
    if (schedule.allDay) {
      if (Temporal.PlainDate.compare(first, last) > 0) return undefined
      return { start: { date: first.toString() }, end: { date: last.add({ days: 1 }).toString() } }
    }
    if (!timePattern.test(schedule.startTime) || !timePattern.test(schedule.endTime)) return undefined
    const start = Temporal.PlainDateTime.from(schedule.startDate + 'T' + schedule.startTime)
      .toZonedDateTime(schedule.timeZone, { disambiguation: 'reject' })
    const end = Temporal.PlainDateTime.from(schedule.endDate + 'T' + schedule.endTime)
      .toZonedDateTime(schedule.endTimeZone || schedule.timeZone, { disambiguation: 'reject' })
    if (Temporal.ZonedDateTime.compare(start, end) >= 0) return undefined
    return { start: { dateTime: start.toString({ timeZoneName: 'never', smallestUnit: 'second' }), timeZone: start.timeZoneId },
      end: { dateTime: end.toString({ timeZoneName: 'never', smallestUnit: 'second' }),
        timeZone: timeZoneRequired ? start.timeZoneId : end.timeZoneId } }
  } catch { return undefined }
}

const isReminder = (value: unknown): value is EventReminder => isObject(value) &&
  (value.method === 'email' || value.method === 'popup') &&
  typeof value.minutes === 'number' && Number.isInteger(value.minutes) && value.minutes >= 0 && value.minutes <= 40320

const isGuest = (value: unknown): value is Guest => isObject(value) &&
  text(value.email, 320) && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(value.email) && typeof value.optional === 'boolean'

const isRule = (value: unknown): value is string => text(value, 16384) &&
  /^(?:RRULE:|EXRULE:|RDATE[:;]|EXDATE[:;])[^\r\n]+$/i.test(value)

export function buildEventPatch(input: unknown, defaultZone: string, existing?: GoogleEvent):
  { patch: EventPatch; sendUpdates: GuestUpdates } | { error: string } {
  if (!isObject(input) || !isObject(input.draft)) return { error: 'Event details are incomplete.' }
  const value = input.draft
  const before = existing && describeEvent(existing, defaultZone).draft
  const sendUpdates = input.sendUpdates
  const meeting = input.meeting
  if (!(sendUpdates === 'all' || sendUpdates === 'externalOnly' || sendUpdates === 'none') ||
    !(meeting === 'keep' || meeting === 'add' || meeting === 'remove')) return { error: 'Check the guest and meeting options.' }
  const patch: EventPatch = {}
  if (!text(value.title, 1024) || (!value.title.trim() && (!before || before.title))) return { error: 'Enter an event name.' }
  if (value.title !== before?.title && value.title.trim() !== before?.title) patch.summary = value.title.trim()
  if (!text(value.location, 4096) || !text(value.description, 65535)) return { error: 'The location or description is too long.' }
  if (value.location !== (before?.location ?? '')) patch.location = value.location
  if (value.description !== (before?.description ?? '')) patch.description = value.description

  const schedule = value.schedule
  if (!isObject(schedule) || typeof schedule.allDay !== 'boolean' ||
    typeof schedule.startDate !== 'string' || !dayPattern.test(schedule.startDate) ||
    typeof schedule.endDate !== 'string' || !dayPattern.test(schedule.endDate) ||
    typeof schedule.startTime !== 'string' || typeof schedule.endTime !== 'string' ||
    typeof schedule.timeZone !== 'string' || !zonePattern.test(schedule.timeZone) ||
    typeof schedule.endTimeZone !== 'string' || (schedule.endTimeZone !== '' && !zonePattern.test(schedule.endTimeZone))) {
    return { error: 'Check the dates, times, and time zones.' }
  }
  if (!Array.isArray(value.recurrence) || value.recurrence.length > 100 || !value.recurrence.every(isRule)) {
    return { error: 'Check the recurrence rules. Use RRULE, RDATE, EXRULE or EXDATE.' }
  }
  const recurrenceChanged = !equal(value.recurrence, before?.recurrence ?? [])
  if (recurrenceChanged && existing?.recurringEventId) return { error: 'Change recurrence from the entire series.' }
  if (recurrenceChanged) patch.recurrence = value.recurrence
  if (!sameSchedule(schedule as EventSchedule, before?.schedule) ||
    (recurrenceChanged && value.recurrence.length && !schedule.allDay && !existing?.start.timeZone)) {
    if (value.recurrence.length && schedule.endTimeZone && schedule.endTimeZone !== schedule.timeZone) {
      return { error: 'Use one time zone for a repeating event.' }
    }
    const times = schedulePatch(schedule as EventSchedule, value.recurrence.length > 0)
    if (!times) return { error: 'Choose valid dates and unambiguous local times. The end must follow the start.' }
    Object.assign(patch, times)
    if (existing?.endTimeUnspecified) patch.endTimeUnspecified = false
  }

  if (!equal(value.guests, before?.guests ?? [])) {
    if (existing?.attendeesOmitted) return { error: 'Google returned a partial guest list. Edit guests in Google Calendar.' }
    if (!Array.isArray(value.guests) || value.guests.length > 500 || !value.guests.every(isGuest)) {
      return { error: 'Enter one valid email address for each guest.' }
    }
    const guestKeys = value.guests.map(guest => guest.email.toLowerCase())
    if (new Set(guestKeys).size !== guestKeys.length) return { error: 'A guest appears more than once.' }
    const currentGuests = new Map((existing?.attendees ?? []).map(guest => [guest.email?.toLowerCase(), guest]))
    const organizers = (existing?.attendees ?? []).filter(guest => guest.organizer)
    patch.attendees = [...organizers, ...value.guests.flatMap((guest, index) => {
      const current = currentGuests.get(guestKeys[index])
      return current?.organizer ? [] : [{ ...current, email: current?.email ?? guest.email, optional: guest.optional }]
    })]
  }
  for (const [key, defaultValue] of [
    ['guestsCanInviteOthers', true], ['guestsCanModify', false], ['guestsCanSeeOtherGuests', true],
  ] as const) {
    if (typeof value[key] !== 'boolean') return { error: 'Check guest permissions.' }
    if (value[key] !== (before?.[key] ?? defaultValue)) patch[key] = value[key]
  }

  if (typeof value.useDefaultReminders !== 'boolean' || !Array.isArray(value.reminders) ||
    value.reminders.length > 5 || !value.reminders.every(isReminder)) {
    return { error: 'Use up to five notifications, from 0 to 40,320 minutes before the event.' }
  }
  if (value.useDefaultReminders !== (before?.useDefaultReminders ?? true) ||
    (!value.useDefaultReminders && !equal(value.reminders, before?.reminders ?? []))) {
    patch.reminders = { useDefault: value.useDefaultReminders, overrides: value.useDefaultReminders ? [] : value.reminders }
  }
  if (!(value.transparency === 'opaque' || value.transparency === 'transparent') ||
    !(value.visibility === 'default' || value.visibility === 'public' || value.visibility === 'private' || value.visibility === 'confidential') ||
    !text(value.colorId, 6) || (value.colorId && value.colorId !== before?.colorId && !googleEventColors.some(([id]) => id === value.colorId))) {
    return { error: 'Check the availability, visibility, and color.' }
  }
  if (value.transparency !== (before?.transparency ?? 'opaque')) patch.transparency = value.transparency
  if (value.visibility !== (before?.visibility ?? 'default')) patch.visibility = value.visibility
  if (value.colorId !== (before?.colorId ?? '')) patch.colorId = value.colorId || null
  if (!validAppearance(value.appearance)) return { error: 'Choose an available icon and style.' }
  if (value.assignee !== undefined && value.assignee !== '' && !todoId(value.assignee)) return { error: 'Choose a family member.' }
  const properties: Record<string, string | null> = {}
  if (value.appearance !== undefined) {
    const { icon, style } = value.appearance
    if (icon !== before?.appearance?.icon) properties.familyBoardIcon = icon ?? null
    if (style !== before?.appearance?.style) properties.familyBoardStyle = style ?? null
  }
  if (value.assignee !== undefined && value.assignee !== (before?.assignee ?? '')) properties.familyBoardAssignee = value.assignee || null
  if (Object.keys(properties).length) patch.extendedProperties = { private: properties }
  if (meeting === 'add' && !existing?.conferenceData && !existing?.hangoutLink) {
    patch.conferenceData = { createRequest: { requestId: randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } } }
  }
  if (meeting === 'remove' && (existing?.conferenceData || existing?.hangoutLink)) patch.conferenceData = null
  const boardDetailsOnly = patch.extendedProperties && Object.keys(patch).length === 1
  return { patch, sendUpdates: boardDetailsOnly ? 'none' : sendUpdates }
}
