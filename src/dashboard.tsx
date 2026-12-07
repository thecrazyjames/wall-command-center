import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { LoadingStatus, Spinner } from './loading-status'
import { AppearanceIcon } from './appearance-picker'
import { choreDone, dateKey, eventColorOf, shift, timeLabel, weekStart } from './family'
import type { Chore } from './family'
import { MealSummary } from './meals'
import type { MealPlan } from './meals'
import { PhotoMontage } from './photos'
import { NotesList } from './family-notes'
import type { useNotes } from './grocery-data'
import type { PhotoLibrary } from './photo-data'
import type { Entry } from './family'
import { Checklist } from './todos'
import { TodayTasks } from './todo-planning'
import { taskSummary } from './todo-details'
import type { TodoActions } from './todo-actions'
import type { TodoList } from './household-types'
import { WidgetGrid } from './widgets'
import type { WidgetDefinition } from './widgets'
import type { useFullscreen } from './fullscreen'
import type { ThemeId } from './settings'

export const sections = ['Home', 'Kids', 'Calendar', 'Chores', 'Meals', 'Weather', 'Photos', 'To-dos', 'Groceries', 'Finances', 'Settings'] as const
export type Section = typeof sections[number]

const glyphs = { Home: '⌂', Kids: '★', Calendar: '▦', Chores: '✓', Meals: '♨', Weather: '☀', Photos: '▧', 'To-dos': '☑', Groceries: '🛒︎', Finances: '◈', Settings: '⚙' }

function SidebarBrand({ name, monogram, theme }: { name: string; monogram?: string; theme: ThemeId }) {
  const label = useRef<HTMLElement>(null)

  useLayoutEffect(() => {
    const element = label.current
    if (!element) return

    function fit() {
      if (!element) return
      element.style.removeProperty('--board-name-scale')
      const width = element.clientWidth
      const textWidth = element.scrollWidth
      if (width && textWidth > width) {
        element.style.setProperty('--board-name-scale', String(Math.max(0.75, (width - 1) / textWidth)))
      }
    }

    fit()
    const resize = new ResizeObserver(fit)
    resize.observe(element)
    document.fonts.addEventListener('loadingdone', fit)
    return () => {
      resize.disconnect()
      document.fonts.removeEventListener('loadingdone', fit)
    }
  }, [name, theme])

  return <div className="app-brand">
    <span aria-hidden="true">{monogram ?? '✦'}</span>
    <strong ref={label} title={name}>{name}</strong>
  </div>
}

export function Sidebar({ section, navigate, fullscreen, boardName, monogram, theme }: {
  section: Section; navigate: (section: Section) => void; fullscreen: ReturnType<typeof useFullscreen>
  boardName: string; monogram?: string; theme: ThemeId
}) {
  return <aside className="app-sidebar">
    <SidebarBrand name={boardName} monogram={monogram} theme={theme} />
    <nav aria-label="Apps">{sections.map(item => (
      <button type="button" key={item} aria-current={item === section ? 'page' : undefined} onClick={() => navigate(item)}>
        <span aria-hidden="true">{glyphs[item]}</span>{item}
      </button>
    ))}</nav>
    <div className="sidebar-footer">
      <button className="sidebar-fullscreen" type="button" aria-disabled={fullscreen.busy} aria-busy={fullscreen.busy}
        onClick={fullscreen.toggle}>
        {fullscreen.busy ? <Spinner /> : <span aria-hidden="true">{fullscreen.active ? '↙' : '⛶'}</span>}{fullscreen.label}
      </button>
    </div>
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

export function GlanceRail({ today, weather, nextEvent, departureMinutes, nextMessage, monogram }: {
  today: Date; weather: WeatherState; nextEvent?: Entry; departureMinutes: number; nextMessage: string; monogram?: string
}) {
  const thisDate = dateKey(today)
  const timeParts = glanceTime.formatToParts(today)
  const hourMinute = timeParts.filter(part => part.type !== 'dayPeriod').map(part => part.value).join('').trim()
  const dayPeriod = timeParts.find(part => part.type === 'dayPeriod')?.value
  const start = weekStart(today, 0)
  const conditions = weather.failed ? undefined : weather.forecast
  const nextDate = nextEvent ? new Date(nextEvent.date + 'T12:00:00') : undefined
  const nextDay = nextEvent?.date === thisDate ? 'Today' : nextEvent?.date === dateKey(shift(today, 1)) ? 'Tomorrow'
    : nextDate?.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
  const place = nextEvent?.location?.trim()
  const departure = departureMinutes && nextEvent?.time && place &&
    !/(https?:\/\/|google meet|online|virtual|zoom|microsoft teams)/i.test(place)
    ? new Date(Date.parse(nextEvent.startsAt ?? nextEvent.date + 'T' + nextEvent.time) - departureMinutes * 60_000)
    : undefined

  return <aside className="glance-rail" aria-label="At a glance">
    {monogram && <span className="glance-monogram" aria-hidden="true">{monogram}</span>}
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
    <section className="glance-next" aria-label="Next Up">
      <h2>Next Up</h2>
      {nextEvent ? <>
        <p className="glance-next-title"><AppearanceIcon appearance={nextEvent.appearance} />{nextEvent.title}</p>
        <p>{nextDay} · {timeLabel(nextEvent.time)}</p>
        {departure && Number.isFinite(departure.getTime()) && <p className="glance-departure">
          Leave by {dateKey(departure) !== nextEvent.date && departure.toLocaleDateString(undefined, { weekday: 'short' }) + ' '}
          {glanceTime.format(departure)}
        </p>}
      </> : <p>{nextMessage}</p>}
    </section>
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
    </> : weather.failed ? <p role="status">Forecast unavailable.</p> : <LoadingStatus label="Loading forecast…" />}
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
      <button className="primary" disabled={status === 'Searching…'}>{status === 'Searching…' ? 'Searching…' : 'Search'}</button>
    </form>
    {status === 'Searching…' ? <LoadingStatus label="Searching for locations…" />
      : status && <p className="widget-meta" role="status">{status}</p>}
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

export function HomePage({ today, events, calendarLoading, weather, photos, navigate, openEvent, openPhoto, lists, openList, toggle, busy, todos, order, onChange, meals, chores, householdLoading, profiles, toggleChore, openChore, quickAdd, notes, openNotes }: {
  today: Date; events: Entry[]; weather: WeatherState; photos: PhotoLibrary; navigate: (section: Section) => void; openEvent: (event: Entry) => void
  calendarLoading: boolean; householdLoading: boolean
  openPhoto: (id: string) => void
  lists: TodoList[]; openList: (id: string) => void; toggle: (listId: string, itemId: string) => void; busy: (listId: string, itemId: string) => boolean
  todos: TodoActions
  order: string[]; onChange: (order: string[]) => void
  meals: MealPlan; chores: Chore[]; profiles: import('./household-types').Profile[]; toggleChore: (id: string) => void
  openChore: (chore: Chore) => void
  quickAdd: () => void
  notes: ReturnType<typeof useNotes>
  openNotes: () => void
}) {
  const widgets: WidgetDefinition[] = [
    { id: 'today', title: 'Today', action: 'Open to-dos', open: () => navigate('To-dos'),
      content: <TodayTasks todos={todos} profiles={profiles} today={today} open={openList} /> },
    { id: 'calendar', title: 'Today’s calendar', action: 'Open calendar', open: () => navigate('Calendar'),
      content: events.length ? <ul className="today-events">{events.map(event => <li key={event.id}><button data-appearance={event.appearance?.style} onClick={() => openEvent(event)}>
        <span>{timeLabel(event.time)}</span><strong><AppearanceIcon appearance={event.appearance} />{event.title}</strong><small className={'member-badge ' + eventColorOf(event)}>{event.source === 'google' ? 'Google Calendar' : event.person}</small>
      </button></li>)}</ul> : calendarLoading ? <LoadingStatus label="Loading today’s calendar…" /> : <p className="widget-meta">No events scheduled for today.</p> },
    { id: 'weather', title: 'Weather', action: 'View forecast', open: () => navigate('Weather'),
      className: 'weather-widget', content: <>
        <WeatherSummary weather={weather} />
        {weather.forecast && <HourlyForecast forecast={weather.forecast} now={today} limit={6} />}
      </> },
    { id: 'photos', title: 'Photos', action: 'Open photos', open: () => navigate('Photos'),
      content: <PhotoMontage library={photos} openPhoto={openPhoto} /> },
    { id: 'finances', title: 'Finances', action: 'Open finances', open: () => navigate('Finances'),
      content: <p className="widget-meta">PIN-protected bills and renewals.</p> },
    { id: 'notes', title: 'Family notes', action: 'Open notes', open: openNotes, content: <NotesList notes={notes} /> },
    { id: 'meals', title: 'Today’s meals', action: 'Plan meals', open: () => navigate('Meals'),
      className: 'meal-widget', content: householdLoading ? <LoadingStatus label="Loading meals…" /> : <MealSummary meals={meals} date={today} /> },
    { id: 'chores', title: 'Today’s chores', action: 'Open chores', open: () => navigate('Chores'),
      content: chores.length ? <ul className="todo-items">{chores.map(chore => {
        const profile = profiles.find(member => member.id === chore.person)
        return <li key={chore.id}>
        <label className={choreDone(chore, today) ? 'todo-complete' : undefined}>
          <input type="checkbox" checked={choreDone(chore, today)} onChange={() => toggleChore(chore.id)} />
          <span>{chore.title} <small className={'member-badge ' + (profile?.color ?? 'violet')}>{profile?.name ?? 'Everyone'}</small></span>
        </label><button className="quiet" type="button" aria-label={'Edit ' + chore.title} onClick={() => openChore(chore)}>Edit</button></li>})}</ul> : householdLoading ? <LoadingStatus label="Loading chores…" /> : <p className="widget-meta">No chores due today.</p> },
    ...lists.map(list => ({
      id: 'todo:' + list.id, title: list.name, action: 'Open list', open: () => openList(list.id),
      content: <Checklist list={list} onToggle={id => toggle(list.id, id)} disabled={id => busy(list.id, id)}
        describe={item => taskSummary(item, profiles, today)} />,
    })),
  ]
  return <WidgetGrid widgets={widgets} order={order} onChange={onChange} quickAdd={quickAdd} />
}
