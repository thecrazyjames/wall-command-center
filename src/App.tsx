import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { choreDone, choreDue, dateKey, eventColorOf, people, removeSampleEvents, sampleChores, timeLabel } from './family'
import type { Chore, Entry, Person } from './family'
import { moveView, useCalendarFeed, useGoogleCalendarStatus, viewDates, views } from './calendar'
import type { View } from './calendar'
import { FinancesPage, GlanceRail, HomePage, Sidebar, useWeather, WeatherPage } from './dashboard'
import type { Section } from './dashboard'
import { TodoPage } from './todos'
import type { TodoList } from './todos'
import { defaultWidgets } from './widgets'
import { useHorizontalSwipe } from './touch'
import { MealsPage } from './meals'
import type { MealPlan } from './meals'
import { ScheduleGrid } from './schedule'
import { ChoreColumns } from './chores'
import { defaultTheme, SettingsPage, themes } from './settings'
import type { ThemeId } from './settings'
import { GoogleCalendarSettings } from './google-calendar'
import { GoogleEventEditor } from './google-event-editor'
import { usePhotoCollection } from './photo-data'
import { PhotosPage } from './photos'
import './themes.css'
import './App.css'

type Editor = { kind: 'event'; item: Entry } | { kind: 'chore'; item: Chore }

function useStored<T,>(key: string, initial: T, migrate?: (stored: T) => T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const stored = localStorage.getItem(key)
      if (!stored) return initial
      const parsed = JSON.parse(stored) as T
      return migrate ? migrate(parsed) : parsed
    } catch { return initial }
  })
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value))
      setFailed(false)
    } catch { setFailed(true) }
  }, [key, value])
  return [value, setValue, failed] as const
}

const format = (date: Date, options: Intl.DateTimeFormatOptions) => date.toLocaleDateString(undefined, options)

function upsert<T extends { id: string }>(items: T[], item: T) {
  return items.some(entry => entry.id === item.id)
    ? items.map(entry => entry.id === item.id ? item : entry) : [...items, item]
}

function FamilyFilter({ label, person, select }: { label: string; person: Person | null; select: (person: Person | null) => void }) {
  return (
    <nav className="filters" aria-label={label}>
            <button className="chip" aria-pressed={!person} onClick={() => select(null)}>All family</button>
            {people.filter(member => member.name !== 'Everyone').map(member => <button key={member.name} className="chip" aria-pressed={person === member.name} onClick={() => select(member.name)}>
              <span className={'avatar ' + member.color} aria-hidden="true">{member.initial}</span>{member.name}
            </button>)}
          </nav>
  )
}

function App() {
  const [events, setEvents, eventStorageFailed] = useStored<Entry[]>('family-board.events.v1', [], removeSampleEvents)
  const [chores, setChores, choreStorageFailed] = useStored('family-board.chores.v1', sampleChores)
  const [meals, setMeals, mealStorageFailed] = useStored<MealPlan>('family-board.meals.v1', {})
  const [lists, setLists, listStorageFailed] = useStored<TodoList[]>('family-board.todos.v1', [])
  const [widgetOrder, setWidgetOrder, widgetStorageFailed] = useStored('family-board.widgets.v1', defaultWidgets)
  const [savedTheme, setTheme, themeStorageFailed] = useStored<ThemeId>('family-board.theme.v1', defaultTheme)
  const theme = themes.some(option => option.id === savedTheme) ? savedTheme : defaultTheme
  const [activeList, setActiveList] = useState<string | null>(null)
  const [today, setToday] = useState(() => new Date())
  const [selected, setSelected] = useState(() => new Date())
  const [touchLayout, setTouchLayout] = useState(() => window.matchMedia('(any-pointer: coarse)').matches)
  const [view, setView] = useState<View>('Week')
  const [signInResult, setSignInResult] = useState(() => new URLSearchParams(window.location.search).get('googleCalendar'))
  const [section, setSection] = useState<Section>(signInResult ? 'Settings' : 'Home')
  const [chorePerson, setChorePerson] = useState<Person | null>(null)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [calendarRevision, setCalendarRevision] = useState(0)
  const [saving, setSaving] = useState(false)
  const [calendarNotice, setCalendarNotice] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const weather = useWeather()
  const photos = usePhotoCollection()
  const google = useGoogleCalendarStatus(section === 'Settings')

  useEffect(() => {
    const url = new URL(window.location.href)
    if (url.searchParams.has('googleCalendar')) {
      url.searchParams.delete('googleCalendar')
      window.history.replaceState(window.history.state, '', url)
    }
  }, [])

  useEffect(() => {
    const timer = window.setInterval(() => setToday(new Date()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (editor && !dialog.current?.open) dialog.current?.showModal()
    if (!editor && dialog.current?.open) dialog.current.close()
  }, [editor])

  const daySwipe = useHorizontalSwipe(direction => setSelected(date => moveView('Day', date, direction)))
  const days = viewDates(view, selected)
  const first = days[0]
  const last = days[days.length - 1]
  const feed = useCalendarFeed(section === 'Calendar' ? first : today, section === 'Calendar' ? last : today, calendarRevision)
  const combinedEvents = [...events, ...(feed?.events ?? [])]
  const todaysEvents = combinedEvents.filter(entry => entry.date === dateKey(today))
    .sort((a, b) => a.time.localeCompare(b.time))
  const heading = view === 'Year' ? String(selected.getFullYear())
    : view === 'Month' ? format(selected, { month: 'long', year: 'numeric' })
    : view === 'Day' ? format(selected, { dateStyle: 'full' })
    : format(first, { month: 'short', day: 'numeric' }) + ' – ' + format(last, { month: 'short', day: 'numeric', year: 'numeric' })
  const eventsByDate = new Map<string, Entry[]>()
  for (const entry of combinedEvents) {
    const list = eventsByDate.get(entry.date) ?? []
    list.push(entry)
    eventsByDate.set(entry.date, list)
  }
  const googleStatus = feed?.status === 'connected' ? 'Google Calendar connected'
    : feed?.status === 'stale' ? 'Google Calendar refresh failed · showing last update'
    : feed?.status === 'partial' ? 'Some Google Calendar events could not be loaded'
    : feed?.status === 'unavailable' ? 'Google Calendar unavailable'
    : feed?.status === 'unconfigured' ? 'Google Calendar not connected' : ''
  const visibleChores = chores.filter(chore => !chorePerson || chore.person === chorePerson || chore.person === 'Everyone')
  function toggleChore(id: string) {
    setChores(items => items.map(chore => {
      if (chore.id !== id || !choreDue(chore, today)) return chore
      return chore.repeat ? { ...chore, completedOn: choreDone(chore, today) ? undefined : dateKey(today) }
        : { ...chore, done: !chore.done }
    }))
  }
  const imported = editor?.kind === 'event' && editor.item.source === 'google'
  const existing = editor && (editor.kind === 'event' ? events : chores).some(item => item.id === editor.item.id)
  const creatingEvent = editor?.kind === 'event' && !imported && !existing
  const saveToGoogle = creatingEvent && google.status?.connected
  const googleEditor = editor?.kind === 'event' && (Boolean(editor.item.googleEventId) || saveToGoogle)
  const waitingForGoogle = creatingEvent && (!google.status || (google.status.configured && !google.status.connected))

  function toggleTodo(listId: string, itemId: string) {
    setLists(previous => previous.map(list => list.id === listId ? {
      ...list, items: list.items.map(item => item.id === itemId ? { ...item, done: !item.done } : item),
    } : list))
  }

  function setPinned(id: string, pinned: boolean) {
    const key = 'todo:' + id
    setWidgetOrder(previous => pinned
      ? previous.includes(key) ? previous : [...previous, key]
      : previous.filter(widget => widget !== key))
  }

  function navigate(next: Section) {
    if (next !== 'Settings') setSignInResult(null)
    setSection(next)
  }

  function openEvent(item: Entry) {
    setCalendarNotice('')
    setEditor({ kind: 'event', item })
  }
  function newEvent(day = selected) {
    setSelected(day)
    openEvent({ id: crypto.randomUUID(), title: '', date: dateKey(day), time: '', person: 'Everyone' })
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editor || imported || googleEditor || waitingForGoogle || saving) return
    const data = new FormData(event.currentTarget)
    const title = String(data.get('title') ?? '').trim()
    if (!title) return
    const assignee = (data.get('person') as Person | null) ?? editor.item.person
    if (editor.kind === 'event') {
      const date = String(data.get('date'))
      const item = { ...editor.item, title, person: assignee, date, time: String(data.get('time') ?? '') }
      setEvents(items => upsert(items, item))
      setSelected(new Date(date + 'T12:00:00'))
    } else {
      const frequency = data.get('repeat')
      const repeat = frequency === 'daily' || frequency === 'weekly' ? frequency : undefined
      const weekday = repeat === 'weekly' ? Number(data.get('weekday')) : undefined
      const sameSchedule = repeat === editor.item.repeat && weekday === editor.item.weekday
      const item: Chore = { ...editor.item, title, person: assignee, repeat, weekday,
        done: sameSchedule ? editor.item.done : false,
        completedOn: sameSchedule ? editor.item.completedOn : undefined }
      setChores(items => upsert(items, item))
    }
    if (editor.kind === 'chore' && chorePerson && assignee !== 'Everyone' && assignee !== chorePerson) setChorePerson(null)
    setEditor(null)
  }

  function googleEventSaved(date: string) {
    setCalendarRevision(revision => revision + 1)
    setCalendarNotice('Event saved to your shared Google calendar.')
    setSelected(new Date(date + 'T12:00:00'))
    setEditor(null)
  }

  function remove() {
    if (!editor || imported) return
    if (editor.kind === 'event') setEvents(items => items.filter(item => item.id !== editor.item.id))
    else setChores(items => items.filter(item => item.id !== editor.item.id))
    setEditor(null)
  }

  return <div className="app-layout" data-theme={theme} data-touch={touchLayout} onPointerDownCapture={event => { if (event.pointerType === 'touch') setTouchLayout(true) }}>
    <GlanceRail today={today} weather={weather} />
    <Sidebar section={section} navigate={navigate} />
    <main>
      {(eventStorageFailed || choreStorageFailed || listStorageFailed || widgetStorageFailed || mealStorageFailed || themeStorageFailed) && <p role="alert" className="storage-alert">Changes are available for this session. The browser could not save them.</p>}
      {section === 'Home' && calendarNotice && <p role="status" className="feed-status calendar-save-notice">{calendarNotice}</p>}
      {section === 'Home' && <HomePage today={today} events={todaysEvents} weather={weather} photos={photos} navigate={navigate} openEvent={openEvent}
        lists={lists} openList={id => { setActiveList(id); setSection('To-dos') }} toggle={toggleTodo}
        order={widgetOrder} onChange={setWidgetOrder} meals={meals} chores={chores.filter(chore => choreDue(chore, today))} toggleChore={toggleChore} />}
      {section === 'To-dos' && <TodoPage lists={lists} activeId={activeList} select={setActiveList} update={setLists}
        toggle={toggleTodo} pinned={id => widgetOrder.includes('todo:' + id)} setPinned={setPinned} />}
      {section === 'Meals' && <MealsPage today={today} meals={meals} update={setMeals} />}
      {section === 'Weather' && <WeatherPage weather={weather} now={today} />}
      {section === 'Photos' && <PhotosPage library={photos} />}
      {section === 'Finances' && <FinancesPage />}
      {section === 'Settings' && <SettingsPage theme={theme} select={setTheme}>
        <GoogleCalendarSettings {...google} result={signInResult} />
      </SettingsPage>}
      {section === 'Calendar' &&
        <section className="calendar" aria-labelledby="calendar-title">
          <div className="calendar-header">
            <div><p className="section-label">Family calendar</p><h1 id="calendar-title">{heading}</h1></div>
            <div className="calendar-actions">
              <button className="quiet icon" aria-label={'Previous ' + view.toLowerCase()} onClick={() => setSelected(moveView(view, selected, -1))}>‹</button>
              <button className="quiet" onClick={() => setSelected(today)}>Today</button>
              <button className="quiet icon" aria-label={'Next ' + view.toLowerCase()} onClick={() => setSelected(moveView(view, selected, 1))}>›</button>
              <button className="primary" onClick={() => newEvent()}>＋ Add event</button>
            </div>
          </div>
          <div className="calendar-options">
            <nav className="view-picker" aria-label="Calendar view">
              {views.map(option => <button className="chip" key={option} aria-pressed={view === option} onClick={() => setView(option)}>{option}</button>)}
            </nav>
            <p className="feed-status" role="status">{calendarNotice || googleStatus}</p>
          </div>
          {view === 'Year' ? <div className="year-grid">
            {Array.from({ length: 12 }, (_, month) => {
              const date = new Date(selected.getFullYear(), month, 1)
              return <section className="year-month" key={month}>
                <h2><button className="month-open" onClick={() => { setSelected(date); setView('Month') }}>{format(date, { month: 'long' })}</button></h2>
                <div className="mini-grid">
                  {viewDates('Month', date).map(day => {
                    const key = dateKey(day)
                    if (day.getMonth() !== month) return <span key={key} />
                    const hasEvents = eventsByDate.has(key)
                    return <button key={key} className={hasEvents ? 'has-events' : ''} aria-current={key === dateKey(today) ? 'date' : undefined}
                      aria-label={format(day, { dateStyle: 'full' }) + (hasEvents ? ', has events' : '')}
                      onClick={() => { setSelected(day); setView('Day') }}>{day.getDate()}</button>
                  })}
                </div>
              </section>
            })}
          </div> : view === 'Day' || view === 'Week' ? (
            <div className={view === 'Day' ? 'schedule-day-view' : undefined} {...(view === 'Day' ? daySwipe : {})}>
              <ScheduleGrid days={days} today={today} eventsByDate={eventsByDate} openEvent={openEvent} addEvent={newEvent} />
            </div>
          ) : <div className="week view-month">
            {days.map(day => {
              const key = dateKey(day)
              const list = (eventsByDate.get(key) ?? []).sort((a, b) => a.time.localeCompare(b.time))
              const outside = day.getMonth() !== selected.getMonth()
              return <section className={'day' + (key === dateKey(today) ? ' current' : '') + (outside ? ' outside' : '')} key={key} aria-label={format(day, { dateStyle: 'full' })}>
                <div className="day-header">
                  <h2><span>{format(day, { weekday: 'short' })}</span><strong>{day.getDate()}</strong></h2>
                  <button className="day-add" aria-label={'Add event on ' + format(day, { month: 'long', day: 'numeric' })} onClick={() => newEvent(day)}>＋</button>
                </div>
                <div className="events">{list.map(item => <button className={'event ' + eventColorOf(item)} key={item.id} onClick={() => openEvent(item)}>
                  <span className="event-time">{timeLabel(item.time)}</span><strong>{item.title}</strong>
                  <span className="event-person">{item.source === 'google' ? 'Google Calendar' : item.person}</span>
                </button>)}</div>
              </section>
            })}
          </div>}
        </section>}
      {section === 'Chores' && <section className="chores" aria-labelledby="chores-title">
          <div className="chores-header">
            <h1 id="chores-title">Chores</h1>
            <button className="primary" aria-label="Add chore" onClick={() => setEditor({ kind: 'chore', item: { id: crypto.randomUUID(), title: '', person: chorePerson ?? 'Everyone', done: false } })}>＋ Add chore</button>
          </div>
          <FamilyFilter label="Filter chores" person={chorePerson} select={setChorePerson} />
          <ChoreColumns chores={visibleChores} today={today} toggle={toggleChore} open={item => setEditor({ kind: 'chore', item })} />
        </section>}
      <dialog ref={dialog} className={googleEditor ? 'google-event-dialog' : undefined} aria-labelledby="editor-title" onClose={() => setEditor(null)}
        onCancel={event => { if (saving) event.preventDefault() }}>
        {googleEditor && editor.kind === 'event' && <GoogleEventEditor key={editor.item.id} item={editor.item}
          timeZone={google.status?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone}
          saving={saving} onSaving={setSaving} onSaved={googleEventSaved} onCancel={() => setEditor(null)} />}
        {!googleEditor && imported && editor.kind === 'event' && <form method="dialog">
          <h2 id="editor-title">{editor.item.title}</h2>
          <p>{format(new Date(editor.item.date + 'T12:00:00'), { dateStyle: 'full' })} · {timeLabel(editor.item.time)}</p>
          <p>This event is from the read-only feed. Open Google Calendar or Apple Calendar to edit it.</p>
          <div className="dialog-actions"><button className="primary" type="submit">Close</button></div>
        </form>}
        {editor && !imported && !googleEditor && <form key={editor.item.id} onSubmit={save}>
          <h2 id="editor-title">{existing ? 'Edit' : 'Add'} {editor.kind}</h2>
          <label>{editor.kind === 'event' ? 'Event name' : 'Chore name'}<input name="title" defaultValue={editor.item.title} required maxLength={120} autoFocus disabled={saving} /></label>
          {editor.kind === 'event' && <div className="form-row">
            <label>Date<input name="date" type="date" required defaultValue={editor.item.date} disabled={saving} /></label>
            <label>Time (optional)<input name="time" type="time" defaultValue={editor.item.time} disabled={saving} /></label>
          </div>}
          {waitingForGoogle && <p role="status">{google.failed ? 'Calendar status is unavailable. Reload Family Board to try again.'
            : google.status ? 'Connect Google Calendar in Settings before adding events.' : 'Checking Google Calendar…'}</p>}
          {editor.kind === 'chore' && <div className="form-row">
            <label>Repeat<select name="repeat" defaultValue={editor.item.repeat ?? ''}>
              <option value="">Never</option><option value="daily">Daily</option><option value="weekly">Weekly</option>
            </select></label>
            <label>Day for weekly chores<select name="weekday" defaultValue={editor.item.weekday ?? today.getDay()}>
              {Array.from({ length: 7 }, (_, index) => <option key={index} value={index}>{new Date(2024, 0, 7 + index).toLocaleDateString(undefined, { weekday: 'long' })}</option>)}
            </select></label>
          </div>}
          <label>Who is it for?<select name="person" defaultValue={editor.item.person}>{people.map(member => <option key={member.name}>{member.name}</option>)}</select></label>
          <div className="dialog-actions">
            {existing && <button className="delete" type="button" onClick={remove}>Delete</button>}
            <button className="quiet" type="button" onClick={() => setEditor(null)} disabled={saving}>Cancel</button>
            <button className="primary" type="submit" disabled={waitingForGoogle}>{creatingEvent ? 'Save on this device' : 'Save'}</button>
          </div>
        </form>}
      </dialog>
    </main>
  </div>
}

export default App
