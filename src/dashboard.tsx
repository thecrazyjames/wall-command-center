import { useEffect, useRef, useState } from 'react'
import type { FormEvent, PointerEvent } from 'react'
import { choreDone, colorOf, dateKey, eventColorOf, shift, timeLabel, weekStart } from './family'
import type { Chore } from './family'
import { MealSummary } from './meals'
import type { MealPlan } from './meals'
import { PhotoMontage } from './photos'
import type { PhotoLibrary } from './photo-data'
import type { Entry } from './family'
import { Checklist } from './todos'
import type { TodoList } from './todos'
import { WidgetGrid } from './widgets'
import type { WidgetDefinition } from './widgets'

export const sections = ['Home', 'Calendar', 'Chores', 'Meals', 'Weather', 'Photos', 'To-dos', 'Finances', 'Settings'] as const
export type Section = typeof sections[number]

const glyphs = { Home: '⌂', Calendar: '▦', Chores: '✓', Meals: '♨', Weather: '☀', Photos: '▧', 'To-dos': '☑', Finances: '◈', Settings: '⚙' }

export function Sidebar({ section, navigate }: { section: Section; navigate: (section: Section) => void }) {
  const tap = useRef<{ pointer: number; item: Section; x: number; y: number } | null>(null)

  function trackTap(event: PointerEvent<HTMLElement>) {
    const start = tap.current
    if (start?.pointer === event.pointerId && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 12) {
      tap.current = null
    }
  }

  function endTap(event: PointerEvent<HTMLButtonElement>, item: Section) {
    trackTap(event)
    const start = tap.current
    if (start?.pointer !== event.pointerId) return
    tap.current = null
    const hit = document.elementFromPoint(event.clientX, event.clientY)
    if (start.item === item && hit && event.currentTarget.contains(hit)) navigate(item)
  }

  return <aside className="app-sidebar">
    <div className="app-brand"><span aria-hidden="true">✦</span><strong>Family<br />Board</strong></div>
    <nav aria-label="Apps" onPointerMove={trackTap} onPointerCancel={event => {
      if (tap.current?.pointer === event.pointerId) tap.current = null
    }}>{sections.map(item => (
      <button type="button" key={item} aria-current={item === section ? 'page' : undefined} onClick={() => navigate(item)}
        onPointerDown={event => {
          if (event.pointerType !== 'touch' || !event.isPrimary) return
          tap.current = { pointer: event.pointerId, item, x: event.clientX, y: event.clientY }
        }}
        onPointerUp={event => endTap(event, item)}>
        <span aria-hidden="true">{glyphs[item]}</span>{item}
      </button>
    ))}</nav>
  </aside>
}

type Place = { id: number; name: string; admin1?: string; country?: string; latitude: number; longitude: number }
type ForecastDay = { date: string; high: number; low: number; rain: number; code: number }
type ForecastHour = { at: number; temperature: number | null; code: number | null; precipitation: number | null; isDay: boolean }
type Forecast = { temperature: number; code: number; days: ForecastDay[]; hours: ForecastHour[]; timeZone: string }
type ForecastResponse = {
  timezone: string
  utc_offset_seconds: number
  current: { temperature_2m: number; weather_code: number }
  daily: { time: number[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: number[]; weather_code: number[] }
  hourly?: { time: number[]; temperature_2m: (number | null)[]; precipitation_probability: (number | null)[]; weather_code: (number | null)[]; is_day: (number | null)[] }
}

const defaultPlace: Place = {
  id: 5207069, name: 'Pottstown', admin1: 'PA', latitude: 40.24537, longitude: -75.64963,
}

function condition(code: number) {
  if (code === 0) return 'Clear'
  if (code <= 2) return 'Partly cloudy'
  if (code === 3) return 'Overcast'
  if (code <= 48) return 'Fog'
  if (code <= 57) return 'Drizzle'
  if (code <= 67 || (code >= 80 && code <= 82)) return 'Rain'
  if (code <= 86) return 'Snow'
  return 'Thunderstorms'
}

function weatherGlyph(code: number, isDay = true) {
  if (code <= 1) return isDay ? '☀' : '☾'
  if (code <= 48) return '☁'
  if (code >= 95) return 'ϟ'
  return '☂'
}

function placeLabel(place: Place) {
  return [...new Set([place.name, place.admin1, place.country].filter(Boolean))].join(', ')
}

export function useWeather() {
  const [place, setPlace] = useState<Place>(() => {
    try { return JSON.parse(localStorage.getItem('family-board.weather-place') ?? 'null') as Place | null ?? defaultPlace }
    catch { return defaultPlace }
  })
  const [result, setResult] = useState<{ placeId: number; forecast?: Forecast; failed?: boolean }>()
  useEffect(() => {
    if (!place) return
    const controller = new AbortController()
    const params = new URLSearchParams({
      latitude: String(place.latitude), longitude: String(place.longitude), timezone: 'auto', timeformat: 'unixtime',
      current: 'temperature_2m,weather_code',
      hourly: 'temperature_2m,weather_code,precipitation_probability,is_day',
      daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code',
      temperature_unit: 'fahrenheit', forecast_days: '5',
    })
    async function refresh() {
      try {
        const response = await fetch('https://api.open-meteo.com/v1/forecast?' + params, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
        })
        if (!response.ok) throw new Error('Forecast unavailable')
        const { current, daily, hourly, timezone, utc_offset_seconds } = await response.json() as ForecastResponse
        const forecast: Forecast = {
          temperature: current.temperature_2m, code: current.weather_code,
          timeZone: timezone,
          days: daily.time.map((time, index) => ({
            date: new Date((time + utc_offset_seconds) * 1000).toISOString().slice(0, 10),
            high: daily.temperature_2m_max[index], low: daily.temperature_2m_min[index],
            rain: daily.precipitation_probability_max[index], code: daily.weather_code[index],
          })),
          hours: hourly?.time.map((time, index) => ({
            at: time * 1000,
            temperature: hourly.temperature_2m[index] ?? null,
            code: hourly.weather_code[index] ?? null,
            precipitation: hourly.precipitation_probability[index] ?? null,
            isDay: hourly.is_day[index] !== 0,
          })) ?? [],
        }
        if (!controller.signal.aborted) setResult({ placeId: place.id, forecast })
      } catch {
        if (!controller.signal.aborted) setResult(previous => ({
          placeId: place.id, failed: true, forecast: previous?.placeId === place.id ? previous.forecast : undefined,
        }))
      }
    }
    void refresh()
    const timer = window.setInterval(refresh, 15 * 60_000)
    return () => { controller.abort(); window.clearInterval(timer) }
  }, [place])
  const current = result?.placeId === place.id ? result : undefined
  return {
    place, forecast: current?.forecast, failed: current?.failed ?? false,
    selectPlace(next: Place) {
      setPlace(next)
      try { localStorage.setItem('family-board.weather-place', JSON.stringify(next)) } catch { /* Session only. */ }
    },
  }
}

type WeatherState = ReturnType<typeof useWeather>
const degrees = (value: number) => Math.round(value) + '°'

const glanceTime = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const glanceWeekday = new Intl.DateTimeFormat(undefined, { weekday: 'long' })
const glanceDate = new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric' })
const glanceDayLabel = new Intl.DateTimeFormat(undefined, { weekday: 'narrow' })

export function GlanceRail({ today, weather }: { today: Date; weather: WeatherState }) {
  const thisDate = dateKey(today)
  const timeParts = glanceTime.formatToParts(today)
  const hourMinute = timeParts.filter(part => part.type !== 'dayPeriod').map(part => part.value).join('').trim()
  const dayPeriod = timeParts.find(part => part.type === 'dayPeriod')?.value
  const start = weekStart(today, 0)
  const conditions = weather.failed ? undefined : weather.forecast

  return <aside className="glance-rail" aria-label="At a glance">
    <div className="glance-date">
      <p className="glance-weekday">{glanceWeekday.format(today)}</p>
      <time className="glance-clock" dateTime={today.toISOString()} aria-label={glanceTime.format(today)}>
        <span>{hourMinute}</span>{dayPeriod && <span className="glance-period">{dayPeriod}</span>}
      </time>
      <time className="glance-date-label" dateTime={thisDate}>{glanceDate.format(today)}</time>
    </div>
    <div className="glance-week" aria-hidden="true">
      {Array.from({ length: 7 }, (_, index) => {
        const day = shift(start, index)
        const key = dateKey(day)
        return <div className={key === thisDate ? 'glance-today' : undefined} key={key}>
          <span>{glanceDayLabel.format(day)}</span><strong>{day.getDate()}</strong>
        </div>
      })}
    </div>
    {conditions && <div className="glance-weather">
      <p><span aria-hidden="true">{weatherGlyph(conditions.code)}</span> {degrees(conditions.temperature)}<span className="glance-unit">F</span></p>
      <p>{weather.place.name} · {condition(conditions.code)}</p>
    </div>}
  </aside>
}

function WeatherSummary({ weather }: { weather: WeatherState }) {
  const data = weather.forecast
  return <>
    <p className="widget-meta">{placeLabel(weather.place)}</p>
    {data && data.days[0] ? <>
      <div className="temperature"><span aria-hidden="true">{weatherGlyph(data.code)}</span>{degrees(data.temperature)}</div>
      <p className="weather-line">{condition(data.code)} · Fahrenheit</p>
      <p className="weather-line">Today · {condition(data.days[0].code)} · High {degrees(data.days[0].high)} · Low {degrees(data.days[0].low)}</p>
    </> : <p role="status">{weather.failed ? 'Forecast unavailable.' : 'Loading forecast…'}</p>}
    {weather.failed && data && <p className="widget-meta" role="status">Showing last forecast</p>}
  </>
}

function HourlyForecast({ forecast, now, limit }: { forecast: Forecast; now: Date; limit: 6 | 24 }) {
  const start = now.getTime()
  const hours = forecast.hours.filter(hour => hour.at >= start && hour.at <= start + limit * 3_600_000).slice(0, limit)
  const compact = limit === 6
  const heading = 'Next ' + limit + ' hours'
  const Heading = compact ? 'h3' : 'h2'
  const time = new Intl.DateTimeFormat(undefined, { timeZone: forecast.timeZone, hour: 'numeric', minute: '2-digit' })
  const day = new Intl.DateTimeFormat(undefined, { timeZone: forecast.timeZone, weekday: 'short', month: 'short', day: 'numeric' })
  const accessibleTime = new Intl.DateTimeFormat(undefined,
    { timeZone: forecast.timeZone, weekday: 'long', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
  return <section className={'hourly-forecast' + (compact ? ' hourly-preview' : '')}>
    <Heading>{heading}</Heading>
    {hours.length ? <ol className="hourly-list" aria-label={heading} tabIndex={compact ? 0 : undefined}>
      {hours.map((hour, index) => {
        const date = day.format(hour.at)
        const caption = hour.code === null ? 'Conditions unavailable' : condition(hour.code)
        return <li key={hour.at}>
          <div className="hourly-when">
            <time dateTime={new Date(hour.at).toISOString()} title={accessibleTime.format(hour.at)}>
              <span className="hourly-accessible">{accessibleTime.format(hour.at)}</span>
              <span aria-hidden="true">{time.format(hour.at)}</span>
            </time>
            {!compact && (index === 0 || day.format(hours[index - 1].at) !== date) && <span className="widget-meta">{date}</span>}
          </div>
          <span className="hourly-icon" aria-hidden="true">{hour.code === null ? '—' : weatherGlyph(hour.code, hour.isDay)}</span>
          <strong>{hour.temperature === null ? '—' : degrees(hour.temperature)}</strong>
          <span className={compact ? 'hourly-accessible' : 'hourly-condition'}>{caption}</span>
          <span className="hourly-precip">
            <span aria-hidden="true">{hour.precipitation === null ? '—' : hour.precipitation + '% precip.'}</span>
            <span className="hourly-accessible">{hour.precipitation === null
              ? 'Precipitation chance unavailable' : hour.precipitation + '% chance of precipitation'}</span>
          </span>
        </li>
      })}
    </ol> : <p className="widget-meta">Hourly forecast unavailable.</p>}
  </section>
}

export function WeatherPage({ weather, now }: { weather: WeatherState; now: Date }) {
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<Place[]>([])
  const [status, setStatus] = useState('')
  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (status === 'Searching…') return
    setMatches([])
    setStatus('Searching…')
    try {
      const params = new URLSearchParams({ name: query.trim(), count: '6', language: 'en' })
      const response = await fetch('https://geocoding-api.open-meteo.com/v1/search?' + params, { signal: AbortSignal.timeout(12_000) })
      if (!response.ok) throw new Error('Search unavailable')
      const data = await response.json() as { results?: Place[] }
      setMatches(data.results ?? [])
      setStatus(data.results?.length ? '' : 'No matching locations found.')
    } catch { setStatus('Location search is unavailable. Try again shortly.') }
  }
  return <section className="app-panel">
    <h1>Weather</h1>
    <div className="weather-detail"><WeatherSummary weather={weather} /></div>
    <form className="city-form" onSubmit={search}>
      <label>Forecast location<input value={query} onChange={event => setQuery(event.target.value)} placeholder="City or ZIP code" required minLength={2} /></label>
      <button className="primary" disabled={status === 'Searching…'}>Search</button>
    </form>
    {status && <p className="widget-meta" role="status">{status}</p>}
    {matches.length > 0 && <ul className="city-results">{matches.map(place => <li key={place.id}><button className="quiet" onClick={() => {
      weather.selectPlace(place)
      setMatches([])
      setQuery('')
    }}>{placeLabel(place)}</button></li>)}</ul>}
    {weather.forecast && <HourlyForecast forecast={weather.forecast} now={now} limit={24} />}
    <h2>Five-day forecast</h2>
    <div className="forecast-grid">{weather.forecast?.days.map((day, index) => <article key={index}>
      <strong>{index === 0 ? 'Today' : day.date ? new Date(day.date + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short' }) : 'Day ' + (index + 1)}</strong>
      <span aria-hidden="true" className="forecast-icon">{weatherGlyph(day.code)}</span>
      <span>{condition(day.code)}</span>
      <span>{degrees(day.high)} / {degrees(day.low)}</span>
      <span>{day.rain == null ? 'Rain chance unavailable' : day.rain + '% rain chance'}</span>
    </article>)}</div>
    <p className="widget-meta"><a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Weather data by Open-Meteo</a></p>
  </section>
}

export function HomePage({ today, events, weather, photos, navigate, openEvent, lists, openList, toggle, order, onChange, meals, chores, toggleChore }: {
  today: Date; events: Entry[]; weather: WeatherState; photos: PhotoLibrary; navigate: (section: Section) => void; openEvent: (event: Entry) => void
  lists: TodoList[]; openList: (id: string) => void; toggle: (listId: string, itemId: string) => void
  order: string[]; onChange: (order: string[]) => void
  meals: MealPlan; chores: Chore[]; toggleChore: (id: string) => void
}) {
  const widgets: WidgetDefinition[] = [
    { id: 'calendar', title: 'Today’s calendar', action: 'Open calendar', open: () => navigate('Calendar'),
      content: events.length ? <ul className="today-events">{events.map(event => <li key={event.id}><button onClick={() => openEvent(event)}>
        <span>{timeLabel(event.time)}</span><strong>{event.title}</strong><small className={'member-badge ' + eventColorOf(event)}>{event.source === 'google' ? 'Google Calendar' : event.person}</small>
      </button></li>)}</ul> : <p className="widget-meta">No events scheduled for today.</p> },
    { id: 'weather', title: 'Weather', action: 'View forecast', open: () => navigate('Weather'),
      className: 'weather-widget', content: <>
        <WeatherSummary weather={weather} />
        {weather.forecast && <HourlyForecast forecast={weather.forecast} now={today} limit={6} />}
      </> },
    { id: 'photos', title: 'Photos', action: 'Open photos', open: () => navigate('Photos'),
      content: <PhotoMontage library={photos} /> },
    { id: 'finances', title: 'Finances', action: 'Open finances', open: () => navigate('Finances'),
      content: <p className="widget-meta">No accounts connected.</p> },
    { id: 'meals', title: 'Today’s meals', action: 'Plan meals', open: () => navigate('Meals'),
      className: 'meal-widget', content: <MealSummary meals={meals} date={today} /> },
    { id: 'chores', title: 'Today’s chores', action: 'Open chores', open: () => navigate('Chores'),
      content: chores.length ? <ul className="todo-items">{chores.map(chore => <li key={chore.id}>
        <label className={choreDone(chore, today) ? 'todo-complete' : undefined}>
          <input type="checkbox" checked={choreDone(chore, today)} onChange={() => toggleChore(chore.id)} />
          <span>{chore.title} <small className={'member-badge ' + colorOf(chore.person)}>{chore.person}</small></span>
        </label></li>)}</ul> : <p className="widget-meta">No chores due today.</p> },
    ...lists.map(list => ({
      id: 'todo:' + list.id, title: list.name, action: 'Open list', open: () => openList(list.id),
      content: <Checklist list={list} onToggle={id => toggle(list.id, id)} />,
    })),
  ]
  return <WidgetGrid widgets={widgets} order={order} onChange={onChange} />
}

export function FinancesPage() {
  return <section className="app-panel">
    <h1>Finances</h1><p>No accounts connected.</p>
    <p className="widget-meta">Account linking and passcode access are pending.</p>
  </section>
}
