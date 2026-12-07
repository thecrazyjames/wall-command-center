import { createHash, randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import type { Connect, Plugin } from 'vite'
import { buildEventPatch, describeEvent, eventAppearance, eventAssignee, readEventBody } from './google-calendar-events.js'
import type { GoogleDate, GoogleEvent } from './google-calendar-events.js'
import { driveFolderProblem, driveFolderRequest, driveReadScope, isDriveId } from './google-drive-photos.js'
import type { DrivePhotoAccess } from './google-drive-photos.js'
import { googleOAuthSession } from './google-oauth-session.js'
import { googleGroceryMail } from './google-grocery-mail.js'
import { dateKey, shift } from './src/family.js'
import type { Entry } from './src/family.js'

const scope = 'https://www.googleapis.com/auth/calendar.events.owned'
const route = '/api/google-calendar'
type GoogleList = { items?: GoogleEvent[]; nextPageToken?: string; accessRole?: string }
type Login = { state: string; verifier: string; redirectUri: string; until: number; purpose: 'calendar' | 'drive' | 'gmail' }
const eventPath = /^\/api\/google-calendar\/events\/([a-zA-Z0-9_-]{1,1024})$/
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone

function dayFrom(value: string) {
  const date = new Date(value + 'T00:00:00')
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && dateKey(date) === value ? date : null
}

function entriesFor(item: GoogleEvent, first: Date, last: Date): Entry[] {
  if (item.status === 'cancelled' || !item.start || !item.end) return []
  const allDay = Boolean(item.start.date)
  const start = allDay ? dayFrom(item.start.date ?? '') : new Date(item.start.dateTime ?? '')
  const end = allDay ? dayFrom(item.end.date ?? '') : new Date(item.end.dateTime ?? '')
  if (!start || !end || !Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return []
  const lastDate = dateKey(new Date(Math.max(start.getTime(), end.getTime() - 1)))
  const startDate = dateKey(start)
  const entries: Entry[] = []
  const appearance = eventAppearance(item)
  const assignee = eventAssignee(item)
  for (let day = start < first ? first : new Date(startDate + 'T00:00:00'); day <= last; day = shift(day, 1)) {
    const date = dateKey(day)
    if (date > lastDate) break
    entries.push({ id: 'google-api-' + item.id + '-' + date, title: item.summary || 'Calendar event',
      date, time: !allDay && date === startDate ? start.toTimeString().slice(0, 5) : '', person: 'Everyone',
      source: 'google', googleEventId: item.id, colorId: item.colorId, appearance, assignee,
      startsAt: !allDay && date === startDate ? start.toISOString() : undefined,
      endsAt: !allDay && date === startDate ? end.toISOString() : undefined, location: item.location })
  }
  return entries
}

function legacyEventPayload(input: unknown) {
  try {
    const value = input as Record<string, unknown>
    if (!value || typeof value.title !== 'string' || typeof value.date !== 'string' ||
      typeof value.time !== 'string' || typeof value.endTime !== 'string' || typeof value.id !== 'string') return null
    const title = value.title.trim()
    const day = dayFrom(value.date)
    const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/
    if (!title || title.length > 120 || !day || !/^[a-f0-9]{32}$/.test(value.id)) return null
    if (!value.time) {
      if (value.endTime) return null
      return { id: value.id, summary: title, start: { date: value.date }, end: { date: dateKey(shift(day, 1)) } }
    }
    if (!timePattern.test(value.time) || (value.endTime && !timePattern.test(value.endTime))) return null
    const start = new Date(value.date + 'T' + value.time + ':00')
    if (start.toTimeString().slice(0, 5) !== value.time) return null
    const end = value.endTime ? new Date(value.date + 'T' + value.endTime + ':00') : new Date(start.getTime() + 3_600_000)
    if (end <= start || (value.endTime && end.toTimeString().slice(0, 5) !== value.endTime)) return null
    return { id: value.id, summary: title, start: { dateTime: start.toISOString() }, end: { dateTime: end.toISOString() } }
  } catch { return null }
}

export function googleCalendarWrite(env: Record<string, string>, allowedHosts: string[]) {
  const clientId = env.GOOGLE_CALENDAR_CLIENT_ID?.trim()
  const clientSecret = env.GOOGLE_CALENDAR_CLIENT_SECRET?.trim()
  const calendarId = env.GOOGLE_CALENDAR_ID?.trim()
  const driveFolder = env.FAMILY_BOARD_DRIVE_FOLDER_ID?.trim()
  const driveConfigured = Boolean(clientId && clientSecret && driveFolder && isDriveId(driveFolder))
  const configured = Boolean(clientId && clientSecret && calendarId)
  const eventsUrl = 'https://www.googleapis.com/calendar/v3/calendars/' + encodeURIComponent(calendarId ?? '') + '/events'
  const calendar = googleOAuthSession({ file: resolve('.env.google-calendar-oauth.local'), clientId, clientSecret, calendarId, defaultScope: scope })
  const photoAccount = googleOAuthSession({ file: resolve('.env.google-drive-oauth.local'), clientId, clientSecret, defaultScope: driveReadScope })
  const gmail = googleGroceryMail(env)
  const logins = new Map<Login['purpose'], Login>()
  const googleFetch = calendar.fetch
  const driveSession = () => photoAccount.hasScope(driveReadScope) ? photoAccount : calendar
  const drive: DrivePhotoAccess = {
    connected: () => driveSession().hasScope(driveReadScope),
    fetch: (url, init) => driveSession().fetch(url, init),
  }

  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const host = req.headers.host ?? ''
    const local = /^127\.0\.0\.1:\d{1,5}$/.test(host)
    const localhost = /^localhost:\d{1,5}$/.test(host)
    const origin = local || localhost ? 'http://' + host : allowedHosts.includes(host) ? 'https://' + host : null
    const apiRead = url.pathname === '/api/calendar' && req.method === 'GET' && configured && calendar.connected()
    if (!url.pathname.startsWith(route + '/') && !apiRead) return next()
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    const send = (status: number, body: object) => {
      res.statusCode = status
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(body))
    }
    const returnToSettings = (result: string) => {
      res.statusCode = 303
      res.setHeader('Location', '/?googleCalendar=' + result)
      res.end()
    }

    void (async () => {
      if (!origin) return send(403, { error: 'Open Family Board directly to use this action.' })
      if (apiRead) {
        const from = url.searchParams.get('from') ?? ''
        const through = url.searchParams.get('through') ?? ''
        const first = dayFrom(from)
        const last = dayFrom(through)
        if (!first || !last || last < first || last > shift(first, 366)) return send(400, { error: 'Invalid date range' })
        const params = new URLSearchParams({ timeMin: first.toISOString(), timeMax: shift(last, 1).toISOString(),
          singleEvents: 'true', maxResults: '2500', fields: 'items(id,summary,start,end,status,colorId,location,extendedProperties(private)),nextPageToken' })
        const events: Entry[] = []
        try {
          for (let page = 0; page < 10; page++) {
            const response = await googleFetch(eventsUrl + '?' + params)
            if (!response.ok) return next()
            const data = await response.json() as GoogleList
            for (const item of data.items ?? []) events.push(...entriesFor(item, first, last))
            if (!data.nextPageToken) return send(200, { status: 'connected', updatedAt: Date.now(), events })
            params.set('pageToken', data.nextPageToken)
          }
          return send(200, { status: 'partial', updatedAt: Date.now(), events })
        } catch { return next() }
      }
      if (url.pathname === route + '/status' && req.method === 'GET') {
        return send(200, { configured, connected: configured && calendar.connected(), canConnectHere: local, timeZone,
          driveConfigured, driveConnected: driveConfigured && drive.connected() })
      }
      if (url.pathname === route + '/callback' && req.method === 'GET') {
        const state = url.searchParams.get('state')
        const transaction = [...logins.values()].find(login => login.state === state)
        if (!local || !transaction || transaction.until < Date.now() ||
          transaction.redirectUri !== 'http://' + req.headers.host + route + '/callback') return send(400, { error: 'Sign-in expired. Start again in Settings.' })
        logins.delete(transaction.purpose)
        const code = url.searchParams.get('code')
        if (transaction.purpose === 'gmail') {
          const result = code ? await gmail.finish(code, transaction.verifier, transaction.redirectUri) : 'gmail-error'
          return returnToSettings(result)
        }
        const forDrive = transaction.purpose === 'drive'
        const session = forDrive ? photoAccount : calendar
        const signInError = forDrive ? 'drive-error' : 'error'
        if (!code) return returnToSettings(signInError)
        try {
          const token = await session.exchange({ code, grant_type: 'authorization_code', code_verifier: transaction.verifier,
            redirect_uri: transaction.redirectUri })
          const granted = token.scope?.split(/\s+/) ?? []
          if (!granted.includes(forDrive ? driveReadScope : scope)) return returnToSettings(forDrive ? 'drive-permission' : 'error')
          if (!token.refresh_token) return returnToSettings(signInError)
          const options = {
            headers: { Authorization: 'Bearer ' + token.access_token }, signal: AbortSignal.timeout(10_000), redirect: 'error',
          } as const
          if (forDrive && driveFolder) {
            const problem = await driveFolderProblem(await fetch(driveFolderRequest(driveFolder), options))
            if (problem) return returnToSettings(problem)
          } else {
            const check = await fetch(eventsUrl + '?maxResults=1&fields=accessRole', options)
            if (!check.ok || (await check.json() as GoogleList).accessRole !== 'owner') return returnToSettings('calendar')
            const previous = calendar.current()
            // Keep the photo connection from older installations that used one combined grant.
            if (previous?.scopes.includes(driveReadScope) && !photoAccount.hasScope(driveReadScope)) photoAccount.save(previous)
          }
          session.save({ refreshToken: token.refresh_token, scopes: granted }, token)
          return returnToSettings(forDrive ? 'drive-connected' : 'connected')
        } catch { return returnToSettings(signInError) }
      }
      const eventId = url.pathname.match(eventPath)?.[1]
      const eventEndpoint = eventId && eventsUrl + '/' + encodeURIComponent(eventId)
      if (eventEndpoint && req.method === 'GET') {
        if (!calendar.connected()) return send(401, { error: 'Connect Google Calendar in Settings to edit this event.' })
        const response = await googleFetch(eventEndpoint)
        if (response.status === 404 || response.status === 410) return send(404, { error: 'This event is no longer on the Family calendar.' })
        if (!response.ok) return send(502, { error: 'Google Calendar could not load this event.' })
        let event = await response.json() as GoogleEvent
        if (url.searchParams.get('scope') === 'series' && event.recurringEventId) {
          const parent = await googleFetch(eventsUrl + '/' + encodeURIComponent(event.recurringEventId))
          if (!parent.ok) return send(502, { error: 'Google Calendar could not load the repeating series.' })
          event = await parent.json() as GoogleEvent
        }
        if (event.status === 'cancelled' || !event.start || !event.end) return send(404, { error: 'This event is no longer on the Family calendar.' })
        return send(200, describeEvent(event, timeZone))
      }
      const deleting = req.method === 'DELETE' && Boolean(eventEndpoint)
      if (req.method !== 'POST' && !(eventEndpoint && req.method === 'PATCH') && !deleting) return send(405, { error: 'Method not allowed' })
      if (req.headers.origin !== origin || req.headers['sec-fetch-site'] === 'cross-site') return send(403, { error: 'Open Family Board directly to use this action.' })
      if (url.pathname === route + '/connect') {
        if (!local) return send(403, { error: 'Start Google sign-in on the PC using the local Family Board URL.' })
        const wantsDrive = url.searchParams.get('drive') === '1'
        const wantsGmail = url.searchParams.get('gmail') === '1'
        if (wantsDrive && wantsGmail) return send(400, { error: 'Choose one Google connection.' })
        if (wantsGmail && !gmail.configured) return send(503, { error: 'Configure the grocery email address and Google OAuth credentials first.' })
        if (wantsDrive && !driveConfigured) return send(503, { error: 'Configure your Google Drive photo folder first.' })
        if (!wantsGmail && !wantsDrive && !configured) return send(503, { error: 'Google Calendar credentials are missing.' })
        const redirectUri = origin + route + '/callback'
        const login: Login = { state: randomBytes(32).toString('base64url'), verifier: randomBytes(48).toString('base64url'),
          redirectUri, until: Date.now() + 10 * 60_000, purpose: wantsGmail ? 'gmail' : wantsDrive ? 'drive' : 'calendar' }
        logins.set(login.purpose, login)
        const params = new URLSearchParams({ client_id: clientId!, redirect_uri: redirectUri, response_type: 'code',
          scope: wantsGmail ? gmail.scopes : wantsDrive ? driveReadScope : scope, access_type: 'offline',
          prompt: wantsGmail || wantsDrive ? 'select_account consent' : 'consent',
          state: login.state, code_challenge_method: 'S256',
          code_challenge: createHash('sha256').update(login.verifier).digest('base64url') })
        if (wantsGmail && gmail.sender) params.set('login_hint', gmail.sender)
        return send(200, { url: 'https://accounts.google.com/o/oauth2/v2/auth?' + params })
      }
      if (!configured) return send(503, { error: 'Google Calendar credentials are missing.' })
      const updating = Boolean(eventEndpoint && req.method === 'PATCH')
      if (!updating && !deleting && url.pathname !== route + '/events') return send(404, { error: 'Unknown calendar action' })
      if (!calendar.connected()) return send(401, { error: 'Connect Google Calendar in Settings before changing events.' })
      if (!deleting && !/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) return send(415, { error: 'Expected JSON' })
      const body = deleting ? undefined : await readEventBody(req)
      if ((updating || deleting) && eventEndpoint) {
        const etag = req.headers['if-match']
        const conflict = deleting ? 'This event changed in Google Calendar. Reload it before deleting.'
          : 'This event changed in Google Calendar. Reload the event before saving your changes.'
        if (typeof etag !== 'string' || !/^"[\x21\x23-\x7e]{1,240}"$/.test(etag)) return send(428, {
          error: deleting ? 'Reload the event before deleting.' : 'Reload the event before saving.',
        })
        const requestedScope = url.searchParams.get('scope')
        if (deleting && requestedScope !== 'event' && requestedScope !== 'occurrence' && requestedScope !== 'series') {
          return send(400, { error: 'Choose which event to delete.' })
        }
        const current = await googleFetch(eventEndpoint)
        if (current.status === 404 || current.status === 410) return send(404, { error: 'This event is no longer on the Family calendar.' })
        if (!current.ok) return send(502, { error: 'Google Calendar could not load this event.' })
        const event = await current.json() as GoogleEvent
        if (event.status === 'cancelled' || !event.start || !event.end) return send(404, { error: 'This event is no longer on the Family calendar.' })
        if (!describeEvent(event, timeZone).canEdit) return send(403, { error: 'This event is managed by its organizer. Open it in Google Calendar.' })
        if (etag !== event.etag) return send(412, { error: conflict })
        if (deleting) {
          const actualScope = event.recurringEventId ? 'occurrence' : event.recurrence?.length ? 'series' : 'event'
          if (actualScope !== requestedScope) return send(412, { error: conflict })
          // Cancel the specific instance to create a recurring exception. Delete a series by its parent ID.
          const occurrence = actualScope === 'occurrence'
          const response = await googleFetch(eventEndpoint + '?sendUpdates=all', occurrence ? {
            method: 'PATCH', headers: { 'Content-Type': 'application/json', 'If-Match': etag },
            body: JSON.stringify({ status: 'cancelled' }),
          } : { method: 'DELETE', headers: { 'If-Match': etag } })
          if (response.status === 412) return send(412, { error: conflict })
          if (response.status === 403) return send(403, { error: 'Google Calendar refused this deletion. Check the calendar permissions.' })
          if (response.status === 404 || response.status === 410) return send(404, { error: 'This event is no longer on the Family calendar.' })
          if (!response.ok || (occurrence && (await response.json() as GoogleEvent).status !== 'cancelled')) {
            return send(502, { error: 'Google Calendar did not confirm the deletion. Reload the event to check.' })
          }
          return send(200, { deleted: true })
        }
        const update = buildEventPatch(body, timeZone, event)
        if ('error' in update) return send(400, update)
        if (!Object.keys(update.patch).length) return send(200, { saved: true })
        const params = new URLSearchParams({ sendUpdates: update.sendUpdates, conferenceDataVersion: '1', supportsAttachments: 'true' })
        const response = await googleFetch(eventEndpoint + '?' + params, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json', 'If-Match': etag }, body: JSON.stringify(update.patch),
        })
        if (response.status === 412) return send(412, { error: conflict })
        if (response.status === 403) return send(403, { error: 'Google Calendar refused this update. Check the organizer and guest permissions.' })
        if (response.status === 400) return send(400, { error: 'Google Calendar rejected a detail. Check recurrence, guests, dates, and Google Meet availability.' })
        if (!response.ok) return send(502, { error: 'Google Calendar did not confirm the update. Reload the event to check.' })
        return send(200, { saved: true })
      }

      const draft = body as { id?: unknown; draft?: unknown } | undefined
      if (draft?.draft) {
        if (typeof draft.id !== 'string' || !/^[a-f0-9]{32}$/.test(draft.id)) return send(400, { error: 'Open a new event and try again.' })
        const update = buildEventPatch(body, timeZone)
        if ('error' in update) return send(400, update)
        const params = new URLSearchParams({ sendUpdates: update.sendUpdates, conferenceDataVersion: '1' })
        const response = await googleFetch(eventsUrl + '?' + params, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: draft.id, ...update.patch }),
        })
        if (response.status === 409) {
          const existing = await googleFetch(eventsUrl + '/' + draft.id)
          if (existing.ok) {
            const saved = await existing.json() as GoogleEvent
            if (saved.status !== 'cancelled' && saved.start && saved.end) {
              const comparison = buildEventPatch(body, timeZone, saved)
              if ('patch' in comparison && !Object.keys(comparison.patch).length) return send(200, { saved: true })
            }
          }
          return send(409, { error: 'Google already has an event from this draft. Close the form and check your calendar.' })
        }
        if (response.status === 400) return send(400, { error: 'Google Calendar rejected a detail. Check recurrence, guests, dates, and Google Meet availability.' })
        if (!response.ok) return send(502, { error: 'Google Calendar did not confirm the save. Please try again.' })
        return send(201, { saved: true })
      }

      const event = legacyEventPayload(body)
      if (!event) return send(400, { error: 'Check the event date and times. The end time must be after the start time.' })
      const response = await googleFetch(eventsUrl, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(event),
      })
      if (response.status === 409) {
        const existing = await googleFetch(eventsUrl + '/' + event.id)
        if (existing.ok) {
          const saved = await existing.json() as GoogleEvent
          const matches = (actual: GoogleDate | undefined, expected: GoogleDate) => expected.date
            ? actual?.date === expected.date
            : Date.parse(actual?.dateTime ?? '') === Date.parse(expected.dateTime ?? '')
          if (saved.status !== 'cancelled' && saved.summary === event.summary &&
            matches(saved.start, event.start) && matches(saved.end, event.end)) return send(200, { saved: true })
          return send(409, { error: 'Google already has an event from this draft. Close the form and check your calendar.' })
        }
      }
      if (!response.ok) return send(502, { error: 'Google Calendar did not confirm the save. Please try again.' })
      send(201, { saved: true })
    })().catch(() => send(502, { error: calendar.connected()
      ? 'Google Calendar is unavailable. Please try again.'
      : 'Google Calendar is disconnected. Reconnect it in Settings.' }))
  }

  const plugin: Plugin = {
    name: 'family-google-calendar-write',
    configureServer(server) { server.middlewares.use(middleware) },
    configurePreviewServer(server) { server.middlewares.use(middleware) },
  }
  return { plugin, drive, gmail }
}
