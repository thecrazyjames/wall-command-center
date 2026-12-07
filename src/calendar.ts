import { useEffect, useState } from 'react'
import { dateKey, shift, weekStart } from './family'
import type { Entry } from './family'

export const views = ['Day', 'Week', 'Month', 'Year'] as const
export type View = typeof views[number]

export function viewDates(view: View, date: Date) {
  const year = date.getFullYear()
  const month = date.getMonth()
  if (view === 'Day') return [date]
  if (view === 'Week') return Array.from({ length: 7 }, (_, i) => shift(weekStart(date, 0), i))
  if (view === 'Month') return Array.from({ length: 42 }, (_, i) => shift(weekStart(new Date(year, month, 1), 0), i))
  return [new Date(year, 0, 1), new Date(year, 11, 31)]
}

export function moveView(view: View, date: Date, amount: number) {
  if (view === 'Day' || view === 'Week') return shift(date, amount * (view === 'Day' ? 1 : 7))
  const next = new Date(date.getFullYear(), date.getMonth() + amount * (view === 'Year' ? 12 : 1), 1)
  const days = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()
  next.setDate(Math.min(date.getDate(), days))
  return next
}

type Feed = { events: Entry[]; status: 'unconfigured' | 'unavailable' | 'connected' | 'stale' | 'partial'; updatedAt?: number }

type GoogleCalendarStatus = {
  configured: boolean
  connected: boolean
  driveConfigured: boolean
  driveConnected: boolean
  canConnectHere: boolean
  timeZone: string
}

export function useGoogleCalendarStatus(checkOnSettings: boolean) {
  const [status, setStatus] = useState<GoogleCalendarStatus>()
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/google-calendar/status', { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        if (!response.ok) throw new Error('Calendar status unavailable')
        const next = await response.json() as GoogleCalendarStatus
        if (!controller.signal.aborted) { setStatus(next); setFailed(false) }
      })
      .catch(() => {
        if (!controller.signal.aborted) { setStatus(undefined); setFailed(true) }
      })
    return () => controller.abort()
  }, [checkOnSettings])

  return { status, failed }
}

export function useCalendarFeed(first: Date, last: Date, revision: number, active = true) {
  const range = 'from=' + dateKey(first) + '&through=' + dateKey(last)
  const [results, setResults] = useState<Record<string, Feed>>({})
  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    async function load() {
      try {
        const response = await fetch('/api/calendar?' + range, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
        })
        if (!response.ok) throw new Error('Calendar unavailable')
        const data = await response.json() as Feed
        if (!controller.signal.aborted) setResults(previous => ({ ...previous, [range]: data }))
      } catch {
        if (!controller.signal.aborted) setResults(previous => ({
          ...previous,
          [range]: previous[range]?.updatedAt ? { ...previous[range], status: 'stale' } : { events: [], status: 'unavailable' },
        }))
      }
    }
    void load()
    const timer = window.setInterval(load, 60_000)
    return () => {
      controller.abort()
      window.clearInterval(timer)
    }
  }, [range, revision, active])
  return results[range]
}
