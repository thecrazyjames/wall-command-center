import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { Entry } from './family'
import { dateKey } from './family'
import { googleEventColors, googleEventPath, googleEventsPath, loadGoogleEvent } from './google-event'
import type { EventSchedule, GoogleEventDetails, GoogleEventDraft, GoogleEventSave, GuestUpdates } from './google-event'
import { DeleteGoogleEvent } from './google-event-delete'
import { LoadingStatus } from './loading-status'
import { AppearancePicker } from './appearance-picker'
import type { Profile } from './household-types'

type EditScope = 'occurrence' | 'series'
const repeatOptions = [
  ['', 'Does not repeat'], ['RRULE:FREQ=DAILY', 'Daily'], ['RRULE:FREQ=WEEKLY', 'Weekly'],
  ['RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', 'Weekdays'], ['RRULE:FREQ=MONTHLY', 'Monthly'], ['RRULE:FREQ=YEARLY', 'Yearly'],
] as const

function newDraft(item: Entry, timeZone: string): GoogleEventDraft {
  const start = new Date(item.date + 'T' + (item.time || '09:00'))
  const end = new Date(start.getTime() + 3_600_000)
  return {
    title: item.title,
    schedule: {
      allDay: !item.time, startDate: item.date, endDate: dateKey(end), startTime: item.time || '09:00',
      endTime: end.toTimeString().slice(0, 5), timeZone, endTimeZone: '',
    },
    location: '', description: '', guests: [], guestsCanInviteOthers: true, guestsCanModify: false,
    guestsCanSeeOtherGuests: true, useDefaultReminders: true, reminders: [], recurrence: [],
    transparency: 'opaque', visibility: 'default', colorId: '', appearance: item.appearance, assignee: item.assignee,
  }
}

export function GoogleEventEditor({ item, profiles, timeZone, saving, onSaving, onSaved, onDeleted, onCancel }: {
  item: Entry; profiles: Profile[]; timeZone: string; saving: boolean; onSaving: (saving: boolean) => void
  onSaved: (date: string) => void; onDeleted: (series: boolean) => void; onCancel: () => void
}) {
  const [scope, setScope] = useState<EditScope>('occurrence')
  const [revision, setRevision] = useState(0)
  const [details, setDetails] = useState<GoogleEventDetails>()
  const [loadError, setLoadError] = useState('')
  const id = item.googleEventId

  useEffect(() => {
    if (!id) return
    const controller = new AbortController()
    loadGoogleEvent(id, scope, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) setDetails(result)
      })
      .catch(error => {
        if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : 'Could not load this event.')
      })
    return () => controller.abort()
  }, [id, scope, revision])

  function reload(nextScope = scope) {
    setDetails(undefined)
    setLoadError('')
    setScope(nextScope)
    setRevision(value => value + 1)
  }

  if (id && !details) return <div className="google-event-loading">
    <h2 id="editor-title">{item.title}</h2>
    {loadError ? <p role="alert">{loadError}</p> : <LoadingStatus label="Loading event details from Google Calendar…" />}
    <div className="dialog-actions">
      <button type="button" className="quiet" onClick={onCancel}>Close</button>
      {loadError && <button type="button" className="primary" onClick={() => reload()}>Try again</button>}
    </div>
  </div>

  return <GoogleEventForm key={details?.id ?? item.id} item={item} profiles={profiles} details={details}
    initial={details?.draft ?? newDraft(item, timeZone)} scope={scope}
    changeScope={details?.isOccurrence || scope === 'series' ? reload : undefined}
    reload={() => reload()} saving={saving} onSaving={onSaving} onSaved={onSaved} onDeleted={onDeleted} onCancel={onCancel} />
}

function GoogleEventForm({ item, profiles, initial, details, scope, changeScope, reload, saving, onSaving, onSaved, onDeleted, onCancel }: {
  item: Entry; profiles: Profile[]; initial: GoogleEventDraft; details?: GoogleEventDetails; scope: EditScope
  changeScope?: (scope: EditScope) => void; reload: () => void; saving: boolean; onSaving: (saving: boolean) => void
  onSaved: (date: string) => void; onDeleted: (series: boolean) => void; onCancel: () => void
}) {
  const [draft, setDraft] = useState(initial)
  const [guestText, setGuestText] = useState('')
  const [sendUpdates, setSendUpdates] = useState<GuestUpdates>('all')
  const [meeting, setMeeting] = useState<GoogleEventSave['meeting']>('keep')
  const initialRepeat = initial.recurrence.join('\n')
  const [repeatMode, setRepeatMode] = useState<string>(repeatOptions.some(([value]) => value === initialRepeat) ? initialRepeat : 'custom')
  const [customRules, setCustomRules] = useState(initialRepeat)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const canEdit = details?.canEdit ?? true
  const readOnly = saving || !canEdit
  const { schedule } = draft

  function update<K extends keyof GoogleEventDraft>(key: K, value: GoogleEventDraft[K]) {
    setDraft(current => ({ ...current, [key]: value }))
  }

  function updateSchedule<K extends keyof EventSchedule>(key: K, value: EventSchedule[K]) {
    setDraft(current => ({ ...current, schedule: { ...current.schedule, [key]: value } }))
  }

  function moveStartDate(value: string) {
    const endDate = schedule.endDate === schedule.startDate || schedule.endDate < value ? value : schedule.endDate
    update('schedule', { ...schedule, startDate: value, endDate })
  }

  function addGuests(value: string) {
    const addresses = value.split(/[\s,;]+/).filter(Boolean)
    const existing = new Set(draft.guests.map(guest => guest.email.toLowerCase()))
    const next = [...draft.guests]
    for (const email of addresses) {
      if (existing.has(email.toLowerCase())) continue
      next.push({ email, optional: false })
      existing.add(email.toLowerCase())
    }
    return next
  }

  function chooseScope(next: EditScope) {
    if (JSON.stringify(draft) !== JSON.stringify(initial) || repeatMode !== (repeatOptions.some(([value]) => value === initialRepeat) ? initialRepeat : 'custom') ||
      customRules !== initialRepeat || guestText.trim() || meeting !== 'keep') {
      setError('Save or cancel your changes before choosing a different part of the series.')
    } else {
      changeScope?.(next)
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (readOnly || conflict || confirmingDelete) return
    setError('')
    const recurrence = details?.isOccurrence ? initial.recurrence
      : repeatMode === 'custom' ? customRules.split(/\r?\n/).map(rule => rule.trim()).filter(Boolean)
      : repeatMode ? [repeatMode] : []
    if (repeatMode === 'custom' && !recurrence.length) { setError('Enter a custom repeat rule.'); return }
    const guests = guestText.trim() ? addGuests(guestText) : draft.guests
    const payload: GoogleEventSave = { draft: { ...draft, guests, recurrence }, sendUpdates: guests.length || initial.guests.length ? sendUpdates : 'none', meeting }
    setGuestText('')
    update('guests', guests)
    onSaving(true)
    try {
      const response = await fetch(details ? googleEventPath(details.id) : googleEventsPath, {
        method: details ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json', ...(details && { 'If-Match': details.etag }) },
        body: JSON.stringify(details ? payload : { ...payload, id: item.id.replaceAll('-', '') }),
        signal: AbortSignal.timeout(30000),
      })
      const result = await response.json()
      if (!response.ok || !result.saved) {
        setConflict(response.status === 412)
        setError(result.error || 'Google Calendar could not save this event.')
        return
      }
      onSaved(scope === 'series' ? item.date : schedule.startDate)
    } catch {
      setError('Could not confirm the save. Check your connection and try again.')
    } finally {
      onSaving(false)
    }
  }

  return <><form className="google-event-form" onSubmit={save}>
    <header>
      <h2 id="editor-title">{details ? 'Edit event' : 'Add event'}</h2>
      <p className="widget-meta">Family · Google Calendar</p>
    </header>
    {changeScope && <label>Edit repeating event
      <select value={scope} disabled={saving} onChange={event => chooseScope(event.target.value === 'series' ? 'series' : 'occurrence')}>
        <option value="occurrence">This event</option><option value="series">Entire series</option>
      </select>
    </label>}
    {scope === 'series' && <p className="widget-meta">Dates below are for the first event in the series.</p>}
    {!canEdit && <p role="status">This event is managed in Google Calendar by its organizer.</p>}
    <fieldset disabled={readOnly} className="event-fields">
      <label>Event name<input value={draft.title} required={!details || Boolean(initial.title)} maxLength={1024}
        onChange={event => update('title', event.target.value)} /></label>
      <AppearancePicker value={draft.appearance} change={appearance => update('appearance', appearance)} />
      <label>Who is it for on Family Board?<select value={draft.assignee ?? ''} onChange={event => update('assignee', event.target.value)}>
        <option value="">Everyone</option>
        {profiles.filter(profile => profile.id !== 'Everyone').map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
        {draft.assignee && !profiles.some(profile => profile.id === draft.assignee) && <option value={draft.assignee}>Saved profile</option>}
      </select></label>
      <label className="event-check"><input type="checkbox" checked={schedule.allDay} onChange={event => updateSchedule('allDay', event.target.checked)} />All day</label>
      <div className="form-row">
        <label>Start date<input type="date" required value={schedule.startDate} onChange={event => moveStartDate(event.target.value)} /></label>
        <label>End date<input type="date" required value={schedule.endDate} onChange={event => updateSchedule('endDate', event.target.value)} /></label>
      </div>
      {!schedule.allDay && <>
        <div className="form-row">
          <label>Start time<input type="time" required value={schedule.startTime} onChange={event => updateSchedule('startTime', event.target.value)} /></label>
          <label>End time<input type="time" required value={schedule.endTime} onChange={event => updateSchedule('endTime', event.target.value)} /></label>
        </div>
        <details className="event-options">
          <summary>Time zones <span className="widget-meta">{schedule.timeZone}</span></summary>
          <div className="form-row">
            <label>Start time zone<input value={schedule.timeZone} required list="event-time-zones" autoCapitalize="none"
              onChange={event => updateSchedule('timeZone', event.target.value)} /></label>
            <label>End time zone<input value={schedule.endTimeZone} placeholder="Same as start" list="event-time-zones" autoCapitalize="none"
              onChange={event => updateSchedule('endTimeZone', event.target.value)} /></label>
          </div>
          <datalist id="event-time-zones">
            {['UTC', ...(Intl.supportedValuesOf?.('timeZone') ?? [])].map(zone => <option key={zone} value={zone} />)}
          </datalist>
        </details>
      </>}
      {!details?.isOccurrence && <label>Repeat<select value={repeatMode} onChange={event => setRepeatMode(event.target.value)}>
        {repeatOptions.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        <option value="custom">Custom rules</option>
      </select></label>}
      {repeatMode === 'custom' && <label>Recurrence rules<textarea rows={3} value={customRules} required
        placeholder="RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=8" onChange={event => setCustomRules(event.target.value)} /></label>}
      <label>Location<input value={draft.location} maxLength={4096} onChange={event => update('location', event.target.value)} /></label>
      <label>Description<textarea value={draft.description} rows={4} maxLength={65535}
        onChange={event => update('description', event.target.value)} /></label>
      <details className="event-options">
        <summary>Guests <span className="widget-meta">{draft.guests.length || ''}</span></summary>
        <div className="event-fields">
          {draft.guests.map((guest, index) => <div className="event-guest" key={guest.email}>
            <span>{guest.email}</span>
            <label className="event-check"><input type="checkbox" checked={guest.optional} onChange={event =>
              update('guests', draft.guests.map((entry, position) => position === index ? { ...entry, optional: event.target.checked } : entry))} />Optional</label>
            <button type="button" className="quiet" aria-label={'Remove ' + guest.email} onClick={() =>
              update('guests', draft.guests.filter((_, position) => position !== index))}>Remove</button>
          </div>)}
          <div className="event-inline">
            <label>Guest email<input value={guestText} inputMode="email" autoCapitalize="none" onChange={event => setGuestText(event.target.value)} /></label>
            <button className="quiet" type="button" disabled={!guestText.trim()} onClick={() => { update('guests', addGuests(guestText)); setGuestText('') }}>Add</button>
          </div>
          {(['guestsCanModify', 'guestsCanInviteOthers', 'guestsCanSeeOtherGuests'] as const).map((key, index) => (
            <label key={key} className="event-check"><input type="checkbox" checked={draft[key]} onChange={event => update(key, event.target.checked)} />
              {['Guests can modify the event', 'Guests can invite others', 'Guests can see the guest list'][index]}</label>
          ))}
        </div>
      </details>
      <details className="event-options">
        <summary>Notifications</summary>
        <div className="event-fields">
          <label className="event-check"><input type="checkbox" checked={draft.useDefaultReminders}
            onChange={event => update('useDefaultReminders', event.target.checked)} />Use calendar default reminders</label>
          {!draft.useDefaultReminders && <>
            {draft.reminders.map((reminder, index) => <div className="event-reminder" key={index}>
              <label>Method<select value={reminder.method} onChange={event => update('reminders', draft.reminders.map((entry, position) =>
                position === index ? { ...entry, method: event.target.value === 'email' ? 'email' : 'popup' } : entry))}>
                <option value="popup">Notification</option><option value="email">Email</option>
              </select></label>
              <label>Minutes before<input type="number" min={0} max={40320} required value={Number.isNaN(reminder.minutes) ? '' : reminder.minutes}
                onChange={event => update('reminders', draft.reminders.map((entry, position) =>
                  position === index ? { ...entry, minutes: event.target.valueAsNumber } : entry))} /></label>
              <button className="quiet" type="button" aria-label={'Remove reminder ' + (index + 1)} onClick={() =>
                update('reminders', draft.reminders.filter((_, position) => position !== index))}>Remove</button>
            </div>)}
            <button className="quiet" type="button" disabled={draft.reminders.length >= 5}
              onClick={() => update('reminders', [...draft.reminders, { method: 'popup', minutes: 10 }])}>Add notification</button>
          </>}
        </div>
      </details>
      <details className="event-options">
        <summary>Availability, visibility, color and video call</summary>
        <div className="event-fields">
          <div className="form-row">
            <label>Show as<select value={draft.transparency} onChange={event => update('transparency', event.target.value === 'opaque' ? 'opaque' : 'transparent')}>
              <option value="opaque">Busy</option><option value="transparent">Free</option>
            </select></label>
            <label>Visibility<select value={draft.visibility} onChange={event => update('visibility', event.target.value as GoogleEventDraft['visibility'])}>
              <option value="default">Default visibility</option><option value="public">Public</option><option value="private">Private</option>
              {initial.visibility === 'confidential' && <option value="confidential">Confidential</option>}
            </select></label>
          </div>
          <label>Event color<select value={draft.colorId} onChange={event => update('colorId', event.target.value)}>
            <option value="">Calendar default</option>{googleEventColors.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            {initial.colorId && !googleEventColors.some(([id]) => id === initial.colorId) && <option value={initial.colorId}>Current color</option>}
          </select></label>
          <label>Video call<select value={meeting} onChange={event => setMeeting(event.target.value as GoogleEventSave['meeting'])}>
            <option value="keep">{details?.hasMeeting ? 'Keep video call' : 'No video call'}</option>
            {details?.hasMeeting ? <option value="remove">Remove video call</option> : <option value="add">Add Google Meet</option>}
          </select></label>
          {details?.meetingLink && <a href={details.meetingLink} target="_blank" rel="noreferrer">Open video call</a>}
        </div>
      </details>
      {(draft.guests.length > 0 || guestText.trim() || initial.guests.length > 0) && <label>Email guests about this change
        <select value={sendUpdates} onChange={event => setSendUpdates(event.target.value as GuestUpdates)}>
          <option value="all">Email all guests</option><option value="externalOnly">Email non-Google guests only</option><option value="none">Skip email</option>
        </select>
      </label>}
    </fieldset>
    {details?.attachments.length ? <section className="event-links" aria-label="Attachments">
      {details.attachments.map((attachment, index) => <a key={index} href={attachment.url} target="_blank" rel="noreferrer">{attachment.title}</a>)}
    </section> : null}
    {details?.htmlLink && <a href={details.htmlLink} target="_blank" rel="noreferrer">Open in Google Calendar</a>}
    {error && <p className="event-error" role="alert">{error}</p>}
    <div className="dialog-actions">
      {details?.canEdit && <button type="button" className="quiet delete" disabled={saving || conflict}
        onClick={() => setConfirmingDelete(true)}>{details.isSeries ? 'Delete series' : 'Delete event'}</button>}
      <button type="button" className="quiet" disabled={saving} onClick={onCancel}>{canEdit ? 'Cancel' : 'Close'}</button>
      {conflict && <button type="button" className="quiet" onClick={reload}>Reload event</button>}
      {canEdit && <button type="submit" className="primary" disabled={saving || conflict}>
        {saving ? 'Saving…' : details ? 'Save changes' : 'Save to Google Calendar'}
      </button>}
    </div>
  </form>
  {confirmingDelete && details && item.googleEventId && <DeleteGoogleEvent originalId={item.googleEventId} initial={details}
    busy={saving} onBusy={onSaving} cancel={() => setConfirmingDelete(false)} reload={reload} onDeleted={onDeleted} />}
  </>
}
