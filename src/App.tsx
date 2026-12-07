import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { choreDone, choreDue, dateKey, eventColorOf, nextFamilyEvent, people, removeSampleEvents, routines, shift, timeLabel } from './family'
import type { Chore, Entry, Routine } from './family'
import { moveView, useCalendarFeed, useGoogleCalendarStatus, viewDates, views } from './calendar'
import type { View } from './calendar'
import { GlanceRail, HomePage, Sidebar, useWeather, WeatherPage } from './dashboard'
import { LoadingStatus } from './loading-status'
import { readAppearance } from './appearance'
import { AppearanceFields, AppearanceIcon } from './appearance-picker'
import { FinancesPage } from './bills'
import type { Section } from './dashboard'
import { TodoPage } from './todos'
import { useTodoActions } from './todo-actions'
import { GroceriesPage } from './groceries'
import type { GroceryCategory } from './grocery-catalog'
import { useGroceries, useNotes } from './grocery-data'
import { QuickAddDialog } from './quick-add'
import type { QuickKind } from './quick-add'
import { quickTaskList } from './quick-command'
import { FamilyNotes } from './family-notes'
import { defaultWidgets } from './widgets'
import { useHorizontalSwipe } from './touch'
import { MealsPage } from './meals'
import { useHousehold } from './household-data'
import { MaintenancePanel, ProfilesPanel, RideEditor, RideReminders, WeeklyBriefing } from './household-panels'
import { choreCheckChanges, defaultBoardName, rideKey, todoKey } from './household-types'
import type { Profile, Todo } from './household-types'
import { ScheduleGrid } from './schedule'
import { ChoreColumns, ChoreSchedule } from './chores'
import { ChoreRewards } from './chore-rewards'
import { KidsPage } from './kids'
import { DeleteRecord } from './delete-record'
import { defaultTheme, SettingsPage, themes } from './settings'
import { useFullscreen } from './fullscreen'
import type { ThemeId } from './settings'
import { GoogleCalendarSettings } from './google-calendar'
import { GroceryEmailSettings } from './grocery-email-settings'
import { GoogleEventEditor } from './google-event-editor'
import { usePhotoCollection } from './photo-data'
import { PhotosPage } from './photos'
import { PhotoFrame } from './photo-frame'
import { defaultDisplay, isQuietTime, normalizeDisplay } from './display-settings'
import './themes.css'
import './App.css'

type Editor = { kind: 'event'; item: Entry } | { kind: 'chore'; item: Chore; version: number }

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

function FamilyFilter({ label, profiles, person, select }: {
  label: string; profiles: Profile[]; person: string | null; select: (person: string | null) => void
}) {
  return (
    <nav className="filters" aria-label={label}>
            <button className="chip" aria-pressed={!person} onClick={() => select(null)}>All family</button>
            {profiles.filter(member => member.id !== 'Everyone').map(member => <button key={member.id} className="chip" aria-pressed={person === member.id} onClick={() => select(member.id)}>
              <span className={'avatar ' + member.color} aria-hidden="true">{member.name.slice(0, 1)}</span>{member.name}
            </button>)}
          </nav>
  )
}

function App() {
  const fullscreen = useFullscreen()
  const [events, setEvents, eventStorageFailed] = useStored<Entry[]>('family-board.events.v1', [], removeSampleEvents)
  const household = useHousehold()
  const { chores, meals, profiles } = household
  const todos = useTodoActions(household)
  const [widgetOrder, setWidgetOrder, widgetStorageFailed] = useStored('family-board.widgets.v1', defaultWidgets)
  const [savedTheme, setTheme, themeStorageFailed] = useStored<ThemeId>('family-board.theme.v1', defaultTheme)
  const [display, setDisplay, displayStorageFailed] = useStored('family-board.display.v1', defaultDisplay, normalizeDisplay)
  const theme = themes.some(option => option.id === savedTheme) ? savedTheme : defaultTheme
  const boardName = household.record('board', 'name') ?? defaultBoardName
  const monogram = new Intl.Segmenter().segment(boardName)[Symbol.iterator]().next().value?.segment.toLocaleUpperCase() ?? 'F'
  const monogramTheme = theme === 'monogram' ? monogram : undefined
  useEffect(() => { document.title = boardName }, [boardName])
  const [activeList, setActiveList] = useState<string | null>(null)
  const [jumpToNotes, setJumpToNotes] = useState(false)
  const [today, setToday] = useState(() => new Date())
  const [selected, setSelected] = useState(() => new Date())
  const [touchLayout, setTouchLayout] = useState(() => window.matchMedia('(any-pointer: coarse)').matches)
  const [view, setView] = useState<View>('Week')
  const [signInResult, setSignInResult] = useState(() => new URLSearchParams(window.location.search).get('googleCalendar'))
  const [section, setSection] = useState<Section>(signInResult ? 'Settings' : 'Home')
  const [initialPhotoId, setInitialPhotoId] = useState<string>()
  const [chorePerson, setChorePerson] = useState<string | null>(null)
  const [choreRoutine, setChoreRoutine] = useState<Routine | null>(null)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [calendarRevision, setCalendarRevision] = useState(0)
  const [saving, setSaving] = useState(false)
  const [choreError, setChoreError] = useState('')
  const [choresUpdating, setChoresUpdating] = useState(false)
  const [editorError, setEditorError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const choreChanges = useRef(new Set<string>())
  const [calendarNotice, setCalendarNotice] = useState('')
  const [quickNotice, setQuickNotice] = useState('')
  const [quickKind, setQuickKind] = useState<QuickKind>('grocery')
  const [allowQuickSwitch, setAllowQuickSwitch] = useState(false)
  const [frameOpen, setFrameOpen] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const quickDialog = useRef<HTMLDialogElement>(null)
  const groceries = useGroceries(section === 'Home' || section === 'Groceries' || section === 'Meals')
  const notes = useNotes(section === 'Home' || section === 'To-dos')
  const weather = useWeather()
  const photos = usePhotoCollection()
  const framePhotos = photos.collection?.photos ?? []
  const frameAvailable = framePhotos.length > 0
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
    if (!display.frameMinutes || !frameAvailable || frameOpen) return
    const delay = display.frameMinutes * 60_000
    let lastActivity = Date.now()
    let timer: number
    const recordActivity = () => { lastActivity = Date.now() }
    const events = ['pointerdown', 'pointermove', 'keydown', 'scroll', 'visibilitychange'] as const
    function check() {
      const remaining = delay - (Date.now() - lastActivity)
      if (remaining > 0) timer = window.setTimeout(check, remaining)
      else if (document.hidden || document.querySelector('dialog[open]')) timer = window.setTimeout(check, 1000)
      else setFrameOpen(true)
    }
    for (const event of events) document.addEventListener(event, recordActivity, { passive: true, capture: true })
    timer = window.setTimeout(check, delay)
    return () => {
      window.clearTimeout(timer)
      for (const event of events) document.removeEventListener(event, recordActivity, true)
    }
  }, [display.frameMinutes, frameAvailable, frameOpen])

  useEffect(() => {
    if (editor && !dialog.current?.open) dialog.current?.showModal()
    if (!editor && dialog.current?.open) dialog.current.close()
  }, [editor])

  useEffect(() => {
    if (section === 'To-dos' && jumpToNotes) {
      const heading = document.getElementById('family-notes-title')
      heading?.focus({ preventScroll: true })
      heading?.scrollIntoView({ block: 'nearest' })
    }
  }, [section, jumpToNotes])

  const daySwipe = useHorizontalSwipe(direction => setSelected(date => moveView('Day', date, direction)))
  const days = viewDates(view, selected)
  const first = days[0]
  const last = days[days.length - 1]
  const upcomingFeed = useCalendarFeed(today, shift(today, 13), calendarRevision)
  const calendarFeed = useCalendarFeed(first, last, calendarRevision, section === 'Calendar')
  const feed = section === 'Calendar' ? calendarFeed : upcomingFeed
  const combinedEvents = [...events, ...(feed?.events ?? [])]
  const upcomingEvents = [...events, ...(upcomingFeed?.events ?? [])]
  const nextEvent = nextFamilyEvent(upcomingEvents, today)
  const todaysEvents = upcomingEvents.filter(entry => entry.date === dateKey(today))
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
  const visibleChores = chores.filter(chore =>
    (!chorePerson || chore.person === chorePerson || chore.person === 'Everyone') && (!choreRoutine || chore.routine === choreRoutine))
  async function toggleChore(id: string) {
    const chore = chores.find(item => item.id === id)
    if (!chore || !choreDue(chore, today) || choreChanges.current.has(id)) return
    choreChanges.current.add(id)
    setChoresUpdating(true)
    setChoreError('')
    try { await household.change(choreCheckChanges(chore, dateKey(today), !choreDone(chore, today))) }
    catch (error) { setChoreError(error instanceof Error ? error.message : 'Could not update this chore.') }
    finally {
      choreChanges.current.delete(id)
      setChoresUpdating(choreChanges.current.size > 0)
    }
  }
  const imported = editor?.kind === 'event' && editor.item.source === 'google'
  const existing = editor && (editor.kind === 'event' ? events : chores).some(item => item.id === editor.item.id)
  const creatingEvent = editor?.kind === 'event' && !imported && !existing
  const saveToGoogle = creatingEvent && google.status?.connected
  const googleEditor = editor?.kind === 'event' && (Boolean(editor.item.googleEventId) || saveToGoogle)
  const waitingForGoogle = creatingEvent && (!google.status || (google.status.configured && !google.status.connected))

  function setPinned(id: string, pinned: boolean) {
    const key = 'todo:' + id
    setWidgetOrder(previous => pinned
      ? previous.includes(key) ? previous : [...previous, key]
      : previous.filter(widget => widget !== key))
  }

  function navigate(next: Section, photoId?: string) {
    if (next !== 'Settings') setSignInResult(null)
    if (next === 'Photos') setInitialPhotoId(photoId)
    setJumpToNotes(false)
    setSection(next)
  }

  function openNotes() {
    setActiveList(null)
    setJumpToNotes(true)
    setSection('To-dos')
  }

  function openEvent(item: Entry) {
    setCalendarNotice('')
    setConfirmDelete(false)
    setEditorError('')
    setEditor({ kind: 'event', item })
  }

  function openQuickAdd(kind: QuickKind = 'grocery', allowSwitch = false) {
    setQuickKind(kind)
    setAllowQuickSwitch(allowSwitch)
    setQuickNotice('')
    quickDialog.current?.showModal()
  }

  async function saveQuickItem(kind: 'grocery' | 'note', item: { id: string; text: string; category?: GroceryCategory }) {
    await (kind === 'grocery' ? groceries : notes).change('POST', '', item)
    setQuickNotice(kind === 'grocery' ? 'Added “' + item.text + '” to groceries.' : 'Added to Family notes.')
  }

  async function saveQuickTask(list: string, item: Todo) {
    if (list === quickTaskList && !household.record('todoLists', list)) {
      await household.change([
        { group: 'todoLists', key: list, value: { id: list, name: 'Family tasks' } },
        { group: 'todoItems', key: todoKey(list, item.id), value: item, expected: 0 },
      ])
    } else if (!await todos.saveTask(list, item, 0)) {
      throw new Error('Could not add the task. Check the list and try again.')
    }
    setQuickNotice('Added “' + item.text + '” to shared tasks.')
  }

  function newChore(title = '') {
    setEditorError('')
    setConfirmDelete(false)
    setEditor({ kind: 'chore', version: 0, item: { id: crypto.randomUUID(), title, person: chorePerson ?? 'Everyone',
      done: false, routine: choreRoutine ?? undefined, repeat: choreRoutine ? 'daily' : undefined } })
  }

  function openChore(item: Chore) {
    setEditorError('')
    setConfirmDelete(false)
    setEditor({ kind: 'chore', item, version: household.version('chores', item.id) })
  }

  function continueQuickAdd(kind: 'chore' | 'event', title: string) {
    if (kind === 'chore') {
      navigate('Chores')
      newChore(title)
    } else {
      navigate('Calendar')
      setSelected(today)
      openEvent({ id: crypto.randomUUID(), title, date: dateKey(today), time: '', person: 'Everyone' })
    }
  }
  function newEvent(day = selected) {
    setSelected(day)
    openEvent({ id: crypto.randomUUID(), title: '', date: dateKey(day), time: '', person: 'Everyone' })
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editor || imported || googleEditor || waitingForGoogle || saving) return
    const data = new FormData(event.currentTarget)
    const title = String(data.get('title') ?? '').trim()
    if (!title) return
    const assignee = String(data.get('person') ?? editor.item.person)
    if (editor.kind === 'event') {
      const date = String(data.get('date'))
      const item: Entry = { ...editor.item, title, person: people.find(person => person.name === assignee)?.name ?? 'Everyone', date, time: String(data.get('time') ?? ''),
        location: String(data.get('location') ?? '').trim() || undefined, appearance: readAppearance(data) }
      setEvents(items => upsert(items, item))
      setSelected(new Date(date + 'T12:00:00'))
    } else {
      const frequency = data.get('repeat')
      const group = data.get('routine')
      const routine = group === 'Morning' || group === 'Bedtime' ? group : undefined
      const repeat = routine ? 'daily' : frequency === 'daily' || frequency === 'weekly' ? frequency : undefined
      const weekday = repeat === 'weekly' ? Number(data.get('weekday')) : undefined
      const sameSchedule = repeat === editor.item.repeat && weekday === editor.item.weekday && routine === editor.item.routine
      const item: Chore = { ...editor.item, title, person: assignee, repeat, weekday, routine,
        done: sameSchedule ? editor.item.done : false,
        completedOn: sameSchedule ? editor.item.completedOn : undefined }
      setSaving(true)
      setEditorError('')
      try { await household.change([{ group: 'chores', key: item.id, value: item, expected: editor.version }]) }
      catch (error) {
        setEditorError(error instanceof Error ? error.message : 'Could not save this chore.')
        return
      } finally { setSaving(false) }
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

  function googleEventDeleted(series: boolean) {
    setCalendarRevision(revision => revision + 1)
    setCalendarNotice((series ? 'Series deleted' : 'Event deleted') + ' from your shared Google calendar.')
    setEditor(null)
  }

  async function remove() {
    if (!editor || imported || saving) return
    if (editor.kind === 'event') setEvents(items => items.filter(item => item.id !== editor.item.id))
    else {
      setSaving(true)
      setEditorError('')
      try { await household.change([{ group: 'chores', key: editor.item.id, value: null, expected: editor.version }]) }
      catch (error) {
        setEditorError(error instanceof Error ? error.message : 'Could not delete this chore.')
        return
      } finally { setSaving(false) }
    }
    setConfirmDelete(false)
    setEditor(null)
  }

  return <div className="app-layout" data-theme={theme} data-touch={touchLayout} onClickCapture={event => {
    if (!touchLayout && event.nativeEvent instanceof PointerEvent && event.nativeEvent.pointerType === 'touch') setTouchLayout(true)
  }}>
    <GlanceRail today={today} weather={weather} nextEvent={nextEvent} departureMinutes={display.departureMinutes} monogram={monogramTheme}
      nextMessage={!upcomingFeed ? 'Checking the calendar…' : upcomingFeed.status === 'unavailable'
        ? 'Calendar unavailable' : 'No events in the next 14 days'} />
    <Sidebar section={section} navigate={navigate} fullscreen={fullscreen} boardName={boardName} monogram={monogramTheme} theme={theme} />
    <main>
      {section !== 'Settings' && fullscreen.notice && <p className="feed-status" role="status">{fullscreen.notice}</p>}
      {(eventStorageFailed || widgetStorageFailed || themeStorageFailed || displayStorageFailed) && <p role="alert" className="storage-alert">Changes are available for this session. The browser could not save them.</p>}
      {household.syncError && <p role="status" className="storage-alert">{household.syncError}</p>}
      {todos.error && section === 'Home' && <p role="alert" className="event-error">{todos.error}</p>}
      {choreError && (section === 'Home' || section === 'Chores' || section === 'Kids') && <p role="alert" className="event-error">{choreError}</p>}
      {choresUpdating && (section === 'Home' || section === 'Chores' || section === 'Kids') && <LoadingStatus label="Updating chores…" />}
      {section === 'Home' && <RideReminders events={upcomingEvents} now={today} household={household} open={openEvent} />}
      {section === 'Home' && calendarNotice && <p role="status" className="feed-status calendar-save-notice">{calendarNotice}</p>}
      {(section === 'Home' || section === 'To-dos' || section === 'Groceries') && <div role="status" className={quickNotice ? 'feed-status' : undefined}>{quickNotice}</div>}
      {section === 'Home' && <HomePage today={today} events={todaysEvents} calendarLoading={!upcomingFeed}
        householdLoading={household.loading} weather={weather} photos={photos} navigate={navigate} openEvent={openEvent}
        openPhoto={id => navigate('Photos', id)}
        lists={todos.lists} openList={id => { setActiveList(id); setSection('To-dos') }} toggle={todos.toggleTask} busy={todos.busy} todos={todos}
        order={widgetOrder} onChange={setWidgetOrder} meals={meals} chores={chores.filter(chore => choreDue(chore, today))}
        profiles={profiles} toggleChore={toggleChore} openChore={openChore} quickAdd={() => openQuickAdd('grocery', true)} notes={notes} openNotes={openNotes} />}
      {section === 'Kids' && <KidsPage household={household} today={today} events={upcomingEvents}
        calendarLoading={!upcomingFeed} calendarUnavailable={upcomingFeed?.status === 'unavailable'}
        openEvent={openEvent} todos={todos} toggleChore={toggleChore} openChore={openChore} choresUpdating={choresUpdating} openProfiles={() => navigate('Settings')} />}
      {section === 'To-dos' && <TodoPage todos={todos} activeId={activeList} select={setActiveList} today={today} household={household}
        pinned={id => widgetOrder.includes('todo:' + id)} setPinned={setPinned}>
        <FamilyNotes notes={notes} onAdd={() => openQuickAdd('note')} />
        <MaintenancePanel today={today} household={household} />
      </TodoPage>}
      {section === 'Groceries' && <GroceriesPage groceries={groceries} onAdd={() => openQuickAdd()} household={household} />}
      {section === 'Meals' && <MealsPage today={today} household={household} groceries={groceries} />}
      {section === 'Weather' && <WeatherPage weather={weather} now={today} />}
      {section === 'Photos' && <PhotosPage library={photos} initialPhotoId={initialPhotoId}
        openFrame={() => setFrameOpen(true)} openSettings={() => navigate('Settings')} />}
      {section === 'Finances' && !frameOpen && <FinancesPage today={today} />}
      {section === 'Settings' && <SettingsPage theme={theme} select={setTheme} display={display} updateDisplay={setDisplay} fullscreen={fullscreen}
        boardName={boardName} monogram={monogram} boardReady={household.ready}
        saveBoardName={name => household.change([{ group: 'board', key: 'name', value: name }])}>
        <GoogleCalendarSettings {...google} result={signInResult} />
        <GroceryEmailSettings result={signInResult} />
        <ProfilesPanel household={household} />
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
            {!feed ? <LoadingStatus label="Loading calendar…" /> : <p className="feed-status" role="status">{calendarNotice || googleStatus}</p>}
          </div>
          <WeeklyBriefing today={today} events={upcomingEvents} meals={meals} ready={household.ready} calendarStatus={upcomingFeed?.status} open={openEvent} />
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
                <div className="events">{list.map(item => <button className={'event ' + eventColorOf(item)} data-appearance={item.appearance?.style} key={item.id} onClick={() => openEvent(item)}>
                  <span className="event-time">{timeLabel(item.time)}</span><strong><AppearanceIcon appearance={item.appearance} />{item.title}</strong>
                  <span className="event-person">{item.source === 'google' ? 'Google Calendar' : item.person}</span>
                </button>)}</div>
              </section>
            })}
          </div>}
        </section>}
      {section === 'Chores' && <section className="chores" aria-labelledby="chores-title">
          <div className="chores-header">
            <h1 id="chores-title">Chores</h1>
            <button className="primary" onClick={() => newChore()}>＋ {choreRoutine ? 'Add routine task' : 'Add chore'}</button>
          </div>
          <FamilyFilter label="Filter chores" profiles={profiles} person={chorePerson} select={setChorePerson} />
          <nav className="filters" aria-label="Filter by routine">
            <button className="chip" aria-pressed={!choreRoutine} onClick={() => setChoreRoutine(null)}>All chores</button>
            {routines.map(routine => <button className="chip" key={routine} aria-pressed={choreRoutine === routine}
              onClick={() => setChoreRoutine(routine)}>{routine}</button>)}
          </nav>
          {household.loading ? <LoadingStatus label="Loading chores…" /> : household.ready &&
            <ChoreColumns chores={visibleChores} profiles={profiles} today={today} toggle={toggleChore} open={openChore} />}
          <ChoreRewards household={household} today={today} />
        </section>}
      <QuickAddDialog dialog={quickDialog} kind={quickKind} onKind={setQuickKind} allowSwitch={allowQuickSwitch}
        saveItem={saveQuickItem} continueToEditor={continueQuickAdd} lists={todos.lists} profiles={profiles}
        today={today} ready={household.ready} saveTask={saveQuickTask} />
      {frameOpen && <PhotoFrame photos={framePhotos} quiet={isQuietTime(today, display)} onExit={() => setFrameOpen(false)} />}
      <dialog ref={dialog} className={googleEditor ? 'google-event-dialog' : undefined} aria-labelledby="editor-title"
        onClose={event => { if (event.target === event.currentTarget) setEditor(null) }}
        onCancel={event => { if (event.target === event.currentTarget && saving) event.preventDefault() }}>
        {googleEditor && editor.kind === 'event' && <GoogleEventEditor key={editor.item.id} item={editor.item} profiles={profiles}
          timeZone={google.status?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone}
          saving={saving} onSaving={setSaving} onSaved={googleEventSaved} onDeleted={googleEventDeleted} onCancel={() => setEditor(null)} />}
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
          {editor.kind === 'event' && <label>Location (optional)<input name="location" maxLength={200} defaultValue={editor.item.location} /></label>}
          {editor.kind === 'event' && <AppearanceFields initial={editor.item.appearance} disabled={saving} />}
          {waitingForGoogle && <p role="status">{google.failed ? 'Calendar status is unavailable. Reload Family Board to try again.'
            : google.status ? 'Connect Google Calendar in Settings before adding events.' : 'Checking Google Calendar…'}</p>}
          {editor.kind === 'chore' && <ChoreSchedule chore={editor.item} today={today} />}
          <label>Who is it for?<select name="person" defaultValue={editor.item.person} disabled={saving}>
            {(editor.kind === 'chore' ? profiles : people.map(member => ({ id: member.name, name: member.name }))).map(member =>
              <option key={member.id} value={member.id}>{member.name}</option>)}
          </select></label>
          {editor.kind === 'chore' && editorError && <p role="alert" className="event-error">{editorError}</p>}
          <div className="dialog-actions">
            {existing && <button className="delete" type="button" disabled={saving} onClick={() => {
              setEditorError('')
              setConfirmDelete(true)
            }}>{'Delete ' + editor.kind}</button>}
            <button className="quiet" type="button" onClick={() => setEditor(null)} disabled={saving}>Cancel</button>
            <button className="primary" type="submit" disabled={waitingForGoogle || saving || editor.kind === 'chore' && !household.ready}>{saving ? 'Saving…' : creatingEvent ? 'Save on this device' : 'Save'}</button>
          </div>
        </form>}
        {editor && existing && confirmDelete && <DeleteRecord title={editor.kind} busy={saving} error={editorError}
          close={() => { setConfirmDelete(false); setEditorError('') }} remove={() => void remove()}>
          “{editor.item.title}” will be removed from {editor.kind === 'chore' ? 'the shared chore board' : 'this device’s calendar'}.
        </DeleteRecord>}
        {editor?.kind === 'event' && (existing || imported) && <RideEditor key={'ride:' + rideKey(editor.item)} event={editor.item} household={household} />}
      </dialog>
    </main>
  </div>
}

export default App
