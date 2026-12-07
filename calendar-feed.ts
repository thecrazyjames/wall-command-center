import { expandRecurringEvent, async as ical } from 'node-ical'
import type { CalendarResponse } from 'node-ical'
import type { Connect, Plugin } from 'vite'
import { dateKey, shift } from './src/family.js'
import type { Entry } from './src/family.js'

const refreshMs = 5 * 60_000

export function googleCalendar(feed: string | undefined): Plugin {
  let calendar: CalendarResponse | undefined
  let updatedAt = 0
  let attemptedAt = 0
  let pending: Promise<void> | undefined

  async function refresh() {
    if (pending) return pending
    if (!feed || Date.now() - attemptedAt < refreshMs) return
    attemptedAt = Date.now()
    const source = feed
    pending = (async () => {
      try {
        const url = new URL(source)
        if (url.origin !== 'https://calendar.google.com' || !url.pathname.startsWith('/calendar/ical/')) return
        const response = await fetch(url, { signal: AbortSignal.timeout(12_000), redirect: 'error' })
        if (!response.ok) return
        const body = await response.text()
        if (!body.trimStart().startsWith('BEGIN:VCALENDAR')) return
        calendar = await ical.parseICS(body)
        updatedAt = Date.now()
      } catch {
        // Retain the last successful feed during a service or network outage.
      }
    })().finally(() => { pending = undefined })
    return pending
  }

  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (url.pathname !== '/api/calendar') return next()
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')
    const send = (status: number, data: object) => {
      res.statusCode = status
      res.end(JSON.stringify(data))
    }
    if (req.method !== 'GET') return send(405, { error: 'Method not allowed' })

    const from = url.searchParams.get('from') ?? ''
    const through = url.searchParams.get('through') ?? ''
    const first = new Date(from + 'T00:00:00')
    const last = new Date(through + 'T00:00:00')
    if (dateKey(first) !== from || dateKey(last) !== through || last < first || last > shift(first, 366)) {
      return send(400, { error: 'Invalid date range' })
    }
    if (!feed) return send(200, { status: 'unconfigured', events: [] })

    void (async () => {
      await refresh()
      if (!calendar) return send(200, { status: 'unavailable', events: [] })
      const events: Entry[] = []
      const rangeEnd = new Date(shift(last, 1).getTime() - 1)
      let partial = false
      for (const event of Object.values(calendar)) {
        if (event?.type !== 'VEVENT' || event.status === 'CANCELLED') continue
        try {
          const instances = expandRecurringEvent(event, {
            from: shift(first, -1), to: shift(rangeEnd, 1), expandOngoing: true,
          })
          for (const instance of instances) {
            if (instance.event.status === 'CANCELLED') continue
            const start = instance.start
            const end = new Date(Math.max(start.getTime(), instance.end.getTime() - 1))
            const startDay = dateKey(start)
            const endDay = dateKey(end)
            const title = typeof instance.summary === 'string' ? instance.summary : instance.summary?.val
            for (let day = new Date((startDay < from ? from : startDay) + 'T00:00:00'); day <= last; day = shift(day, 1)) {
              const date = dateKey(day)
              if (date > endDay) break
              events.push({
                id: 'google-' + event.uid + '-' + start.getTime() + '-' + date,
                title: String(title || 'Calendar event'), date,
                time: instance.isFullDay || date !== startDay ? '' : start.toTimeString().slice(0, 5),
                startsAt: !instance.isFullDay && date === startDay ? start.toISOString() : undefined,
                endsAt: !instance.isFullDay && date === startDay ? instance.end.toISOString() : undefined,
                location: typeof instance.event.location === 'string' ? instance.event.location : undefined,
                person: 'Everyone', source: 'google',
              })
            }
          }
        } catch {
          partial = true
        }
      }
      send(200, { events, updatedAt, status: partial ? 'partial' : updatedAt < attemptedAt ? 'stale' : 'connected' })
    })().catch(() => send(500, { error: 'Calendar unavailable' }))
  }

  return {
    name: 'family-google-calendar',
    configureServer(server) { server.middlewares.use(middleware) },
    configurePreviewServer(server) { server.middlewares.use(middleware) },
  }
}
