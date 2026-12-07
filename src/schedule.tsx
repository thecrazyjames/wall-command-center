import { dateKey, eventColorOf, timeLabel } from './family'
import type { Entry } from './family'
import { AppearanceIcon } from './appearance-picker'

type Props = {
  days: Date[]
  today: Date
  eventsByDate: ReadonlyMap<string, Entry[]>
  openEvent: (entry: Entry) => void
  addEvent: (day: Date) => void
}

function EventTiles({ events, open }: { events: Entry[]; open: (event: Entry) => void }) {
  return <div className="schedule-events">{events.map(event => (
    <button className={'event schedule-event ' + eventColorOf(event)} data-appearance={event.appearance?.style} key={event.id} onClick={() => open(event)}>
      <strong><AppearanceIcon appearance={event.appearance} />{event.title}</strong>
      <span className="event-time">
        {[event.time && timeLabel(event.time), event.source === 'google' ? 'Google Calendar' : event.person].filter(Boolean).join(' · ')}
      </span>
    </button>
  ))}</div>
}

export function ScheduleGrid({ days, today, eventsByDate, openEvent, addEvent }: Props) {
  const todayKey = dateKey(today)
  const columns = days.map(date => {
    const key = dateKey(date)
    const events = [...(eventsByDate.get(key) ?? [])].sort((a, b) => a.time.localeCompare(b.time))
    const hours = new Map<number, Entry[]>()
    for (const event of events) {
      if (!event.time) continue
      const hour = Number(event.time.slice(0, 2))
      const entries = hours.get(hour) ?? []
      entries.push(event)
      hours.set(hour, entries)
    }
    return { date, key, hours, allDay: events.filter(event => !event.time) }
  })
  const eventHours = columns.flatMap(column => Array.from(column.hours.keys()))
  const firstHour = Math.min(7, ...eventHours)
  const lastHour = Math.max(20, ...eventHours)
  const hours = Array.from({ length: lastHour - firstHour + 1 }, (_, index) => firstHour + index)
  const todayClass = (key: string) => key === todayKey ? 'schedule-current' : undefined

  return <div className={'schedule-viewport ' + (days.length === 1 ? 'schedule-single' : 'schedule-week')}
    role="region" aria-label="Scrollable calendar schedule" tabIndex={0}>
    <table className="schedule-grid" aria-label="Calendar by hour">
      <colgroup>{columns.map(({ key }) => <col key={key} />)}<col className="schedule-ruler-col" /></colgroup>
      <thead><tr>
        {columns.map(({ date, key }) => (
          <th key={key} scope="col" className={todayClass(key)}>
            <div className="schedule-day">
              <div><span>{date.toLocaleDateString(undefined, { weekday: days.length === 1 ? 'long' : 'short' })}</span>
                <strong>{date.getDate()}</strong></div>
              <button className="quiet icon" aria-label={'Add event on ' + date.toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}
                onClick={() => addEvent(date)}>＋</button>
            </div>
          </th>
        ))}
        <th scope="col" className="schedule-ruler">Time</th>
      </tr></thead>
      <tbody>
        <tr className="schedule-all-day">
          {columns.map(({ key, allDay }) => <td className={todayClass(key)} key={key}><EventTiles events={allDay} open={openEvent} /></td>)}
          <th scope="row" className="schedule-ruler">All day</th>
        </tr>
        {hours.map(hour => <tr key={hour}>
          {columns.map(({ key, hours: entries }) => (
            <td className={todayClass(key)} key={key}><EventTiles events={entries.get(hour) ?? []} open={openEvent} /></td>
          ))}
          <th scope="row" className="schedule-ruler">{timeLabel(String(hour).padStart(2, '0') + ':00')}</th>
        </tr>)}
      </tbody>
    </table>
  </div>
}
