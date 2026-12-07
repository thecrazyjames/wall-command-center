import { useState } from 'react'
import type { FormEvent } from 'react'
import { dateKey, shift, timeLabel } from './family'
import type { Entry } from './family'
import type { Household } from './household-data'
import { defaultProfiles, isChildProfile, mealLabel, profileColors, rideKey } from './household-types'
import type { Maintenance, MealPlan, Profile, Ride } from './household-types'
import { DeleteRecord } from './delete-record'

function useAction() {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState(false)
  async function run(action: () => Promise<string>) {
    if (busy) return
    setBusy(true)
    setMessage('')
    setError(false)
    try { setMessage(await action()) }
    catch (problem) {
      setMessage(problem instanceof Error && problem.name === 'Error' ? problem.message : 'Could not save. Try again.')
      setError(true)
    } finally { setBusy(false) }
  }
  const status = message && <p className={error ? 'event-error' : 'feed-status'} role={error ? 'alert' : 'status'}>{message}</p>
  return { busy, run, status, error: error ? message : '' }
}

const field = (data: FormData, name: string) => String(data.get(name) ?? '').trim()
const shortDate = (date: Date) => date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })

export function ProfilesPanel({ household }: { household: Household }) {
  const [editing, setEditing] = useState<Profile>()
  const [expected, setExpected] = useState(0)
  const [deleting, setDeleting] = useState(false)
  const formId = editing?.id ?? 'new'
  const action = useAction()
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const id = editing?.id ?? crypto.randomUUID()
    const name = field(data, 'name')
    const color = field(data, 'color') as Profile['color']
    const child = data.get('child') === 'on'
    if (!name || !profileColors.includes(color)) return
    void action.run(async () => {
      await household.change([{ group: 'profiles', key: id, value: { id, name, color, child }, expected }])
      form.reset()
      setEditing(undefined)
      setExpected(0)
      return name + ' saved.'
    })
  }
  return <section className="app-panel household-panel" aria-labelledby="profiles-title">
    <h2 id="profiles-title">Family profiles</h2>
    <div className="view-picker">
      {household.profiles.filter(profile => profile.id !== 'Everyone').map(profile => <button key={profile.id} type="button"
        className="chip" aria-pressed={profile.id === editing?.id} disabled={action.busy || !household.ready}
        onClick={() => { setEditing(profile); setExpected(household.version('profiles', profile.id)) }}>
        <span className={'avatar ' + profile.color} aria-hidden="true">{profile.name.slice(0, 1)}</span>{profile.name}
      </button>)}
    </div>
    <form key={formId} className="household-form" onSubmit={save}>
      <label>Profile name<input name="name" required maxLength={36} defaultValue={editing?.name} /></label>
      <label>Profile color<select name="color" defaultValue={editing?.color ?? 'violet'}>
        {profileColors.map(color => <option key={color} value={color}>{color[0].toUpperCase() + color.slice(1)}</option>)}
      </select></label>
      <label className="profile-child-choice"><input name="child" type="checkbox" defaultChecked={editing ? isChildProfile(editing) : false} />Show on Kids’ Today</label>
      <button className="primary" type="submit" disabled={action.busy || !household.ready}>{editing ? 'Save profile' : 'Add profile'}</button>
      {editing && !defaultProfiles.some(profile => profile.id === editing.id) &&
        <button className="delete" type="button" disabled={action.busy} onClick={() => setDeleting(true)}>Delete profile</button>}
      {editing && <button className="quiet" type="button" disabled={action.busy} onClick={() => { setEditing(undefined); setExpected(0) }}>Cancel</button>}
    </form>
    <div className="household-import">
      <button className="quiet" type="button" disabled={action.busy} onClick={() => void action.run(async () => {
        const count = await household.importDevice()
        return count ? 'This device’s saved data has been merged into the shared board.' : 'This device has no saved meals, chores, or lists to import.'
      })}>Import this device’s meals, chores, and lists</button>
    </div>
    {!deleting && action.status}
    {editing && deleting && <DeleteRecord title="profile" busy={action.busy} error={action.error} close={() => setDeleting(false)}
      remove={() => void action.run(async () => {
        await household.change([{ group: 'profiles', key: editing.id, value: null, expected }])
        setDeleting(false)
        setEditing(undefined)
        setExpected(0)
        return editing.name + ' deleted.'
      })}>
      Delete {editing.name} from the family board? Their chores will move to Everyone, and their to-dos will become unassigned.
      Their ride assignments and active reward setup will be cleared.
    </DeleteRecord>}
  </section>
}

function eventStart(event: Entry) {
  if (!event.time && !event.startsAt) return NaN
  return Date.parse(event.startsAt ?? event.date + 'T' + event.time)
}

export function WeeklyBriefing({ today, events, meals, ready, calendarStatus, open }: {
  today: Date; events: Entry[]; meals: MealPlan; ready: boolean; calendarStatus?: string; open: (event: Entry) => void
}) {
  const week = Array.from({ length: 7 }, (_, index) => {
    const day = shift(today, index)
    const key = dateKey(day)
    const entries = events.filter(event => event.date === key)
    const windowStart = new Date(key + 'T00:00:00').getTime()
    const windowEnd = shift(new Date(windowStart), 1).getTime()
    const timed = events.flatMap(entry => {
      const start = eventStart(entry)
      if (!Number.isFinite(start)) return []
      const end = Math.max(start + 1, entry.endsAt ? Date.parse(entry.endsAt) : start + 1)
      return start < windowEnd && end > windowStart ? [{ entry, start, end }] : []
    }).sort((a, b) => a.start - b.start)
    const conflicts = timed.flatMap((current, i) => timed.slice(i + 1).filter(other => other.start < current.end)
      .map(other => [current.entry.title, other.entry.title].join(' overlaps ')))
    const early = timed.filter(event => event.start >= windowStart && new Date(event.start).getHours() < 9)
    return { day, key, entries, conflicts, early, dinner: mealLabel(meals[key]?.Dinner) }
  })
  const conflictDays = week.filter(day => day.conflicts.length).length
  const earlyDays = week.filter(day => day.early.length).length
  const missing = week.filter(day => !day.dinner).length
  return <details className="household-panel briefing">
    <summary>Weekly briefing <small>{shortDate(today)} – {shortDate(week[6].day)}</small></summary>
    <p className="widget-meta">{!calendarStatus ? 'Checking the calendar…' :
      ['unavailable', 'partial', 'stale'].includes(calendarStatus) ? 'Some calendar information may be incomplete.' : ''}
      {' '}{conflictDays === 1 ? '1 day with conflicts' : conflictDays + ' days with conflicts'} · {earlyDays} with early starts
      {ready && ' · ' + missing + ' without dinner plans'}</p>
    <div className="briefing-week">{week.map(day => <section className="household-tile" key={day.key}>
      <h3>{shortDate(day.day)}</h3>
      {!!day.conflicts.length && <ul className="briefing-conflicts">{day.conflicts.map((conflict, index) => <li key={index}>{conflict}</li>)}</ul>}
      {!!day.early.length && <p><strong>Early</strong> {day.early.map(({ entry }) => timeLabel(entry.time) + ' ' + entry.title).join(' · ')}</p>}
      {day.entries.length > 0 && <ul className="briefing-events">{day.entries.map(entry => <li key={entry.id}>
        <button type="button" className="quiet" onClick={() => open(entry)}>{timeLabel(entry.time)} · {entry.title}</button>
      </li>)}</ul>}
      {ready && <p className="widget-meta">{day.dinner ? 'Dinner · ' + day.dinner : 'Dinner still open'}</p>}
    </section>)}</div>
  </details>
}

function ridePeople(ride: Ride, profiles: Profile[]) {
  const name = (id: string) => profiles.find(profile => profile.id === id)?.name ?? id
  return [ride.dropoff && 'Drop-off · ' + name(ride.dropoff), ride.pickup && 'Pickup · ' + name(ride.pickup)].filter(Boolean).join('  /  ')
}

export function RideEditor({ event, household }: { event: Entry; household: Household }) {
  const key = rideKey(event)
  const saved = household.record('rides', key)
  const revision = household.version('rides', key)
  const [draft, setDraft] = useState<(Ride & { version: number }) | null>(null)
  const [deleting, setDeleting] = useState<number>()
  const action = useAction()
  const active = draft ?? { ...(saved ?? { dropoff: '', pickup: '', reminder: 15 }), version: revision }
  function update(value: Partial<Ride>) { setDraft({ ...active, ...value }) }
  function save(submit: FormEvent<HTMLFormElement>) {
    submit.preventDefault()
    const { version, ...value } = active
    void action.run(async () => {
      await household.change([{ group: 'rides', key, value: value.dropoff || value.pickup ? value : null, expected: version }])
      setDraft(null)
      return value.dropoff || value.pickup ? 'Ride assignments saved.' : 'Ride assignments cleared.'
    })
  }
  return <details className="household-panel ride-editor" open={saved ? true : undefined}>
    <summary>Rides {saved && <small>{ridePeople(saved, household.profiles)}</small>}</summary>
    <form className="household-form" onSubmit={save}>
      <label>Drop-off<select value={active.dropoff} onChange={e => update({ dropoff: e.target.value })} disabled={action.busy}>
        <option value="">Unassigned</option>{household.profiles.filter(p => p.id !== 'Everyone').map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select></label>
      <label>Pickup<select value={active.pickup} onChange={e => update({ pickup: e.target.value })} disabled={action.busy}>
        <option value="">Unassigned</option>{household.profiles.filter(p => p.id !== 'Everyone').map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select></label>
      <label>Remind before the event<select value={active.reminder} onChange={e => update({ reminder: Number(e.target.value) })} disabled={action.busy}>
        {[0, 5, 10, 15, 20, 30, 45, 60, 90, 120].map(minutes => <option key={minutes} value={minutes}>{minutes ? minutes + ' minutes' : 'Off'}</option>)}
      </select></label>
      <button type="submit" className="primary" disabled={!household.ready || action.busy || !draft}>Save ride</button>
      {saved && <button type="button" className="quiet" disabled={!household.ready || action.busy}
        onClick={() => setDeleting(revision)}>Delete ride</button>}
      {draft && <button type="button" className="quiet" onClick={() => setDraft(null)} disabled={action.busy}>Undo edits</button>}
    </form>
    <p className="widget-meta">Home shows drop-off before the event starts and pickup before it ends.</p>
    {deleting === undefined && action.status}
    {deleting !== undefined && <DeleteRecord title="ride" busy={action.busy} error={action.error} close={() => setDeleting(undefined)}
      remove={() => void action.run(async () => {
        await household.change([{ group: 'rides', key, value: null, expected: deleting }])
        setDraft(null)
        setDeleting(undefined)
        return 'Ride assignments cleared.'
      })}>Clear the drop-off, pickup, and reminders for “{event.title}”?</DeleteRecord>}
  </details>
}

export function RideReminders({ events, now, household, open }: {
  events: Entry[]; now: Date; household: Household; open: (event: Entry) => void
}) {
  const rides = events.flatMap(event => {
    const ride = household.record('rides', rideKey(event))
    const start = eventStart(event)
    if (!ride || !ride.reminder || !Number.isFinite(start)) return []
    const end = event.endsAt ? Date.parse(event.endsAt) : start
    const reminders = end > start
      ? [{ when: start, assignment: { ...ride, pickup: '' } }, { when: end, assignment: { ...ride, dropoff: '' } }]
      : [{ when: start, assignment: ride }]
    return reminders.flatMap(({ when, assignment }) => {
      const remaining = when - now.getTime()
      return (assignment.dropoff || assignment.pickup) && remaining >= 0 && remaining <= ride.reminder * 60_000
        ? [{ event, assignment, remaining, when }] : []
    })
  }).sort((a, b) => a.remaining - b.remaining)
  return rides.length > 0 && <aside className="household-panel ride-reminder" aria-label="Ride reminders">
    <h2>Ride reminders</h2>
    {rides.map(({ event, assignment, remaining, when }) => <button key={event.id + ':' + when} type="button" className="quiet" onClick={() => open(event)}>
      <strong>{event.title} · {remaining < 60_000 ? 'Now' : 'In ' + Math.ceil(remaining / 60_000) + ' min'}</strong>
      <span>{ridePeople(assignment, household.profiles)}</span>
    </button>)}
  </aside>
}

export function MaintenancePanel({ today, household }: { today: Date; household: Household }) {
  const action = useAction()
  const [edit, setEdit] = useState<{ task: Maintenance; expected: number }>()
  const key = dateKey(today)
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    const title = field(fields, 'title')
    if (!title) return
    const task = { ...edit?.task, id: edit?.task.id ?? crypto.randomUUID(), title, due: field(fields, 'due'), days: Number(fields.get('days')) }
    void action.run(async () => {
      await household.change([{ group: 'maintenance', key: task.id, value: task, expected: edit?.expected ?? 0 }])
      setEdit(undefined)
      form.reset()
      return task.title + ' saved.'
    })
  }
  function complete(task: Maintenance) {
    void action.run(async () => {
      const due = dateKey(shift(today, task.days))
      await household.change([{ group: 'maintenance', key: task.id, value: { ...task, due, completedOn: key } }])
      return task.title + ' completed. Next due ' + shortDate(new Date(due + 'T12:00')) + '.'
    })
  }
  return <details className="household-panel">
    <summary>Home maintenance</summary>
    <form key={edit?.task.id ?? 'new'} className="household-form" onSubmit={save}>
      <label>Maintenance task<input name="title" required maxLength={120} defaultValue={edit?.task.title} /></label>
      <label>Due date<input name="due" type="date" required defaultValue={edit?.task.due ?? key} /></label>
      <label>Repeat every (days)<input name="days" type="number" required min="1" max="3650" defaultValue={edit?.task.days ?? 30} /></label>
      <button type="submit" className="primary" disabled={action.busy || !household.ready}>{edit ? 'Save task' : 'Add maintenance task'}</button>
      {edit && <button type="button" className="quiet" onClick={() => setEdit(undefined)} disabled={action.busy}>Cancel</button>}
    </form>
    <ul className="household-items">{[...household.maintenance].sort((a, b) => a.due.localeCompare(b.due)).map(task =>
      <li className="household-tile" key={task.id}>
        <div><strong>{task.title}</strong><p className="widget-meta">
          {task.due < key ? 'Overdue' : 'Due'} · {shortDate(new Date(task.due + 'T12:00'))} · Every {task.days} days
        </p></div>
        <div className="view-picker">
          <button type="button" className="primary" aria-label={'Mark ' + task.title + ' done'} disabled={action.busy || task.completedOn === key}
            onClick={() => complete(task)}>{task.completedOn === key ? 'Done today' : 'Mark done'}</button>
          <button type="button" className="quiet" aria-label={'Edit ' + task.title} disabled={action.busy}
            onClick={() => setEdit({ task, expected: household.version('maintenance', task.id) })}>Edit</button>
          <button type="button" className="quiet" aria-label={'Remove ' + task.title} disabled={action.busy}
            onClick={() => void action.run(async () => {
              await household.change([{ group: 'maintenance', key: task.id, value: null }])
              if (edit?.task.id === task.id) setEdit(undefined)
              return task.title + ' removed.'
            })}>Remove</button>
        </div>
      </li>)}</ul>
    {action.status}
  </details>
}
