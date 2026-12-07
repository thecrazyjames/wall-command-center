import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { choreDone, choreDue, dateKey, nextFamilyEvent, timeLabel } from './family'
import type { Chore, Entry } from './family'
import type { Household } from './household-data'
import { familyWeek, isChildProfile, personWeekKey, rewardCheckCount, rewardChoices } from './household-types'
import type { ActivityIdea, HouseholdSnapshot, Profile } from './household-types'
import { AppearanceFields, AppearanceIcon } from './appearance-picker'
import { readAppearance } from './appearance'
import { LoadingStatus } from './loading-status'
import { Checklist } from './todos'
import type { TodoActions } from './todo-actions'
import { taskSummary } from './todo-details'
import { AppDialog } from './app-dialog'
import { DeleteRecord } from './delete-record'

function useKidsAction() {
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(action: () => Promise<void>) {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError('')
    try { await action() }
    catch (problem) {
      setError(problem instanceof Error && problem.name === 'Error' ? problem.message : 'Could not save. Try again.')
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  return { run, busy, error }
}

function KidsReward({ household, person, week }: { household: Household; person: Profile; week: string }) {
  const key = personWeekKey(person.id, week)
  const target = household.record('rewards', person.id)
  const claimed = household.record('rewardClaims', key)
  const count = rewardCheckCount(household.choreChecks, person.id, week)
  const choices = target ? rewardChoices(target) : []
  const [selection, select] = useState('')
  const [editing, edit] = useState<number>()
  const [deleting, setDeleting] = useState<number>()
  const choice = choices.includes(selection) ? selection : claimed?.title && choices.includes(claimed.title) ? claimed.title : choices[0]
  const action = useKidsAction()

  function claim(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!choice || !target || (!claimed && count < target.goal)) return
    const expected = editing ?? household.version('rewardClaims', key)
    void action.run(async () => {
      await household.change([{ group: 'rewardClaims', key, expected, value: { title: choice } }])
      edit(undefined)
      select('')
    })
  }

  return <article className={'organizer-card kids-card kids-reward tone-' + person.color} data-appearance={target?.appearance?.style}>
    <h3><AppearanceIcon appearance={target?.appearance} />Weekly reward</h3>
    {target ? <>
      <progress aria-label="Weekly reward progress" value={Math.min(count, target.goal)} max={target.goal} />
      <p>{count} of {target.goal} checkoffs</p>
      {!claimed && count < target.goal && <p className="widget-meta">{target.goal - count} to go · {choices.join(' or ')}</p>}
    </> : !claimed && <p className="widget-meta">Set a goal in Chores → Chore rewards.</p>}
    {claimed && <div className="view-picker">
      <p role="status"><strong>Claimed</strong> · {claimed.title}</p>
      {editing === undefined && choices.length > 0 && <button className="quiet" type="button" disabled={action.busy}
        onClick={() => edit(household.version('rewardClaims', key))}>Edit claim</button>}
      {editing === undefined && choices.length === 0 && <button className="quiet" type="button" disabled={action.busy}
        onClick={() => { select(claimed.title); edit(household.version('rewardClaims', key)) }}>Edit claim</button>}
      <button className="quiet" type="button" disabled={action.busy}
        onClick={() => setDeleting(household.version('rewardClaims', key))}>Delete claim</button>
    </div>}
    {target && ((!claimed && count >= target.goal) || editing !== undefined) && <form className="kids-claim household-form" onSubmit={claim}>
        <label>Pick your reward<select value={choice} disabled={action.busy} onChange={event => select(event.target.value)}>
          {choices.map(title => <option key={title}>{title}</option>)}
        </select></label>
        <button type="submit" className="primary" disabled={action.busy || !choice}>{action.busy ? 'Saving…' : claimed ? 'Save claim' : 'Claim reward'}</button>
        {editing !== undefined && <button className="quiet" type="button" disabled={action.busy} onClick={() => { edit(undefined); select('') }}>Cancel</button>}
      </form>}
    {!target && claimed && editing !== undefined && <form className="household-form" onSubmit={event => {
      event.preventDefault()
      if (!selection.trim()) return
      void action.run(async () => {
        await household.change([{ group: 'rewardClaims', key, expected: editing, value: { title: selection.trim() } }])
        edit(undefined)
        select('')
      })
    }}>
      <label>Reward<input value={selection} maxLength={100} required onChange={event => select(event.target.value)} /></label>
      <button className="primary" type="submit" disabled={action.busy}>Save claim</button>
      <button className="quiet" type="button" disabled={action.busy} onClick={() => { edit(undefined); select('') }}>Cancel</button>
    </form>}
    {deleting !== undefined && <DeleteRecord title="reward claim" busy={action.busy} error={action.error} close={() => setDeleting(undefined)}
      remove={() => void action.run(async () => {
        await household.change([{ group: 'rewardClaims', key, expected: deleting, value: null }])
        setDeleting(undefined)
        edit(undefined)
        select('')
      })}>The claim for “{claimed?.title}” will be removed.</DeleteRecord>}
    {deleting === undefined && action.error && <p className="event-error" role="alert">{action.error}</p>}
  </article>
}

function RewardHistory({ household, week }: { household: Household; week: string }) {
  const [editing, setEditing] = useState<{ key: string; title: string; expected: number; mode: 'edit' | 'delete' }>()
  const action = useKidsAction()
  const claims = household.rewardClaims.filter(claim => claim.week < week ||
    !household.profiles.some(profile => profile.id === claim.person && isChildProfile(profile))).sort((a, b) => b.week.localeCompare(a.week))
  function update(title?: string) {
    if (!editing) return
    void action.run(async () => {
      await household.change([{ group: 'rewardClaims', key: editing.key, expected: editing.expected, value: title ? { title } : null }])
      setEditing(undefined)
    })
  }
  if (!claims.length && !editing) return null
  return <details className="household-panel">
    <summary>Reward claims</summary>
    <ul className="household-items">{claims.map(claim => <li className="household-tile" key={claim.key}>
      <div><strong>{claim.title}</strong><p className="widget-meta">
        {household.profiles.find(person => person.id === claim.person)?.name ?? 'Former profile'} · Week of {claim.week}
      </p></div>
      <div className="view-picker">
        <button className="quiet" type="button" aria-label={'Edit claim for ' + claim.title}
          onClick={() => setEditing({ ...claim, expected: household.version('rewardClaims', claim.key), mode: 'edit' })}>Edit</button>
        <button className="quiet" type="button" aria-label={'Delete claim for ' + claim.title}
          onClick={() => setEditing({ ...claim, expected: household.version('rewardClaims', claim.key), mode: 'delete' })}>Delete</button>
      </div>
    </li>)}</ul>
    {editing?.mode === 'edit' && <AppDialog labelledBy="edit-claim-title" close={() => setEditing(undefined)} busy={action.busy}>
      <form onSubmit={event => {
        event.preventDefault()
        const title = String(new FormData(event.currentTarget).get('title') ?? '').trim()
        if (title) update(title)
      }}>
        <h2 id="edit-claim-title">Edit reward claim</h2>
        <label>Reward<input name="title" defaultValue={editing.title} required autoFocus maxLength={100} /></label>
        {action.error && <p className="event-error" role="alert">{action.error}</p>}
        <div className="dialog-actions">
          <button className="quiet" type="button" disabled={action.busy} onClick={() => setEditing(undefined)}>Cancel</button>
          <button className="primary" type="submit" disabled={action.busy}>Save claim</button>
        </div>
      </form>
    </AppDialog>}
    {editing?.mode === 'delete' && <DeleteRecord title="reward claim" busy={action.busy} error={action.error}
      close={() => setEditing(undefined)} remove={() => update()}>The claim for “{editing.title}” will be removed.</DeleteRecord>}
  </details>
}

function FamilyVote({ household, week, selectedChild }: { household: Household; week: string; selectedChild?: string }) {
  const people = household.profiles.filter(profile => profile.id !== 'Everyone')
  const [selected, select] = useState('')
  const person = people.find(profile => profile.id === (selected || selectedChild)) ?? people[0]
  const voter = person ? personWeekKey(person.id, week) : ''
  const ballot = voter ? household.record('activityVotes', voter) : null
  const ideas = household.activityIdeas.filter(idea => idea.week === week)
  const votes = new Map<string, number>()
  people.forEach(profile => {
    const vote = household.record('activityVotes', personWeekKey(profile.id, week))
    if (vote) votes.set(vote.idea, (votes.get(vote.idea) ?? 0) + 1)
  })
  const [formKey, setFormKey] = useState(0)
  const pendingIdea = useRef<ActivityIdea | undefined>(undefined)
  const action = useKidsAction()
  const editorAction = useKidsAction()
  const [editor, setEditor] = useState<{ idea: ActivityIdea; expected: number; mode: 'edit' | 'delete' }>()

  function updateIdea(value: ActivityIdea | null) {
    if (!editor) return
    void editorAction.run(async () => {
      await household.change([{ group: 'activityIdeas', key: editor.idea.id, expected: editor.expected, value }])
      setEditor(undefined)
    })
  }

  function ideaActions(idea: ActivityIdea) {
    const expected = household.version('activityIdeas', idea.id)
    return <>
      <button className="quiet" type="button" aria-label={'Edit ' + idea.title}
        onClick={() => setEditor({ idea, expected, mode: 'edit' })}>Edit</button>
      <button className="quiet" type="button" aria-label={'Delete ' + idea.title}
        onClick={() => setEditor({ idea, expected, mode: 'delete' })}>Delete</button>
    </>
  }

  function suggest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const title = String(fields.get('activity') ?? '').trim()
    if (!person || !title) return
    const previous = pendingIdea.current
    const id = previous?.title === title && previous.person === person.id && previous.week === week ? previous.id : crypto.randomUUID()
    const idea = { id, title, person: person.id, week, appearance: readAppearance(fields) }
    pendingIdea.current = idea
    void action.run(async () => {
      try { await household.change([{ group: 'activityIdeas', key: id, expected: 0, value: idea }]) }
      catch (problem) {
        const snapshot = (problem as { snapshot?: HouseholdSnapshot }).snapshot
        if (!snapshot?.records.activityIdeas?.[id]?.value) throw problem
      }
      pendingIdea.current = undefined
      setFormKey(key => key + 1)
    })
  }

  return <section className="kids-vote" aria-labelledby="kids-vote-title">
    <div className="widget-heading">
      <h2 id="kids-vote-title">What should we do together?</h2>
      <label>Taking part as<select value={person?.id ?? ''} onChange={event => select(event.target.value)} disabled={action.busy}>
        {people.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
      </select></label>
    </div>
    <p className="widget-meta">Everyone gets one vote each week. You can change your pick until Sunday.</p>
    {ideas.length ? <ul className="kids-ideas">{ideas.map(idea => {
      const count = votes.get(idea.id) ?? 0
      const picked = ballot?.idea === idea.id
      const author = people.find(profile => profile.id === idea.person)
      return <li className="organizer-card kids-card" key={idea.id} data-appearance={idea.appearance?.style}>
        <h3><AppearanceIcon appearance={idea.appearance} />{idea.title}</h3>
        <p className="widget-meta">{author?.name ?? 'Family'} · {count} {count === 1 ? 'vote' : 'votes'}</p>
        <div className="view-picker"><button className={picked ? 'chip' : 'quiet'} type="button" aria-pressed={picked} disabled={action.busy || !person}
          aria-label={'Vote for ' + idea.title} onClick={() => void action.run(async () => {
            await household.change([{ group: 'activityVotes', key: voter, value: picked ? null : { idea: idea.id } }])
          })}>{picked ? 'Your vote · Remove' : 'Vote'}</button>
          {ideaActions(idea)}
        </div>
      </li>
    })}</ul> : <p className="widget-meta">Add the first idea for this week.</p>}
    <form key={formKey} className="kids-suggest" onSubmit={suggest}>
      <label>Suggest an activity<input name="activity" maxLength={100} required placeholder="Family bike ride" disabled={action.busy} /></label>
      <AppearanceFields disabled={action.busy} />
      <button className="primary" type="submit" disabled={action.busy || !person}>Add idea</button>
    </form>
    {action.busy && <LoadingStatus label="Saving…" />}
    {action.error && <p role="alert" className="event-error">{action.error}</p>}
    {household.activityIdeas.some(idea => idea.week < week) && <details className="household-panel">
      <summary>Past activity ideas</summary>
      <ul className="household-items">{household.activityIdeas.filter(idea => idea.week < week)
        .sort((a, b) => b.week.localeCompare(a.week)).map(idea => <li className="household-tile" key={idea.id}>
          <div><strong><AppearanceIcon appearance={idea.appearance} />{idea.title}</strong>
            <p className="widget-meta">Week of {idea.week}</p></div>
          <div className="view-picker">{ideaActions(idea)}</div>
        </li>)}</ul>
    </details>}
    {editor?.mode === 'edit' && <AppDialog labelledBy="edit-idea-title" close={() => setEditor(undefined)} busy={editorAction.busy}>
      <form onSubmit={event => {
        event.preventDefault()
        const fields = new FormData(event.currentTarget)
        const title = String(fields.get('title') ?? '').trim()
        if (title) updateIdea({ ...editor.idea, title, appearance: readAppearance(fields) })
      }}>
        <h2 id="edit-idea-title">Edit activity idea</h2>
        <label>Activity<input name="title" required maxLength={100} defaultValue={editor.idea.title} autoFocus /></label>
        <AppearanceFields initial={editor.idea.appearance} disabled={editorAction.busy} />
        {editorAction.error && <p className="event-error" role="alert">{editorAction.error}</p>}
        <div className="dialog-actions">
          <button className="quiet" type="button" disabled={editorAction.busy} onClick={() => setEditor(undefined)}>Cancel</button>
          <button className="primary" type="submit" disabled={editorAction.busy}>Save idea</button>
        </div>
      </form>
    </AppDialog>}
    {editor?.mode === 'delete' && <DeleteRecord title="activity idea" busy={editorAction.busy} error={editorAction.error}
      close={() => setEditor(undefined)} remove={() => updateIdea(null)}>“{editor.idea.title}” and its votes will be removed.</DeleteRecord>}
  </section>
}

export function KidsPage({ household, today, events, calendarLoading, calendarUnavailable, openEvent, todos, toggleChore, openChore, choresUpdating, openProfiles }: {
  household: Household; today: Date; events: Entry[]; calendarLoading: boolean; calendarUnavailable: boolean
  openEvent: (event: Entry) => void; todos: TodoActions; toggleChore: (id: string) => void
  openChore: (chore: Chore) => void
  choresUpdating: boolean; openProfiles: () => void
}) {
  const children = household.profiles.filter(profile => profile.id !== 'Everyone' && isChildProfile(profile))
  const [selected, select] = useState('')
  const [voting, setVoting] = useState(false)
  const child = children.find(profile => profile.id === selected) ?? children[0]
  const week = household.week ?? familyWeek(today)
  const date = dateKey(today)
  const ownEvents = child ? events.filter(event => {
    const owner = event.assignee || event.person
    return owner === 'Everyone' || owner === 'Kids' || owner === child.id || !household.profiles.some(profile => profile.id === owner)
  }) : []
  const next = nextFamilyEvent(ownEvents, today)
  const tasks = child ? todos.lists.flatMap(list => {
    const items = list.items.filter(item => (item.assignee === child.id || item.assignee === 'Kids') &&
      (item.due ? item.due === date || !item.done && item.due < date : !item.done))
    return items.length ? [{ ...list, items }] : []
  }) : []
  const chores = child ? household.chores.filter(chore => chore.person === child.id && choreDue(chore, today)) : []
  return <section className="app-panel kids-page" aria-labelledby="kids-title">
    <div className="widget-heading">
      <h1 id="kids-title">Kids</h1>
      <div className="view-picker" aria-label="Kids views" role="group">
        <button className="chip" type="button" aria-pressed={!voting} onClick={() => setVoting(false)}>Today</button>
        <button className="chip" type="button" aria-pressed={voting} onClick={() => setVoting(true)}>Family vote</button>
      </div>
    </div>
    {!household.ready ? (household.loading && <LoadingStatus label="Loading family board…" />)
      : voting ? <FamilyVote household={household} week={week} selectedChild={child?.id} />
      : child ? <>
        <div className="view-picker kids-profiles" role="group" aria-label="Choose a child">
          {children.map(profile => <button type="button" className="chip" key={profile.id} aria-pressed={child.id === profile.id}
            onClick={() => select(profile.id)}><span className={'avatar ' + profile.color} aria-hidden="true">{profile.name.slice(0, 1)}</span>{profile.name}</button>)}
        </div>
        <h2>Today for {child.name}</h2>
        <div className="kids-today-grid">
          <section className={'organizer-card kids-card tone-' + child.color}>
            <h3>Next up</h3>
            {next ? <button className="quiet kids-event" type="button" data-appearance={next.appearance?.style} onClick={() => openEvent(next)}>
              <strong><AppearanceIcon appearance={next.appearance} />{next.title}</strong>
              <span>{next.date === date ? 'Today' : new Date(next.date + 'T12:00:00').toLocaleDateString(undefined, {
                weekday: 'short', month: 'short', day: 'numeric',
              })} · {timeLabel(next.time)}</span>
            </button> : calendarLoading ? <LoadingStatus label="Loading calendar…" />
              : <p className="widget-meta">{calendarUnavailable ? 'Calendar is unavailable.' : 'Nothing coming up on the calendar.'}</p>}
          </section>
          <KidsReward key={personWeekKey(child.id, week)} household={household} person={child} week={week} />
          <section className={'organizer-card kids-card tone-' + child.color}>
            <h3>My to-dos</h3>
            {tasks.length ? tasks.map(list => <div className="kids-task-group" key={list.id}>
              <h4>{list.name}</h4>
              <Checklist list={list} onToggle={id => todos.toggleTask(list.id, id)} describe={item => taskSummary(item, [], today)}
                disabled={id => todos.busy(list.id, id)} />
            </div>) : <p className="widget-meta">No to-dos assigned for today.</p>}
            {todos.error && <p className="event-error" role="alert">{todos.error}</p>}
          </section>
          <section className={'organizer-card kids-card tone-' + child.color}>
            <h3>My chores</h3>
            {chores.length ? <Checklist list={{ id: child.id, name: 'My chores',
              items: chores.map(chore => ({ id: chore.id, text: chore.title, done: choreDone(chore, today) })) }}
              onToggle={toggleChore} onEdit={item => {
                const chore = chores.find(value => value.id === item.id)
                if (chore) openChore(chore)
              }} disabled={() => choresUpdating} />
              : <p className="widget-meta">No chores assigned for today.</p>}
          </section>
        </div>
      </> : <div className="kids-suggest">
        <p>Choose which family profiles appear on Kids’ Today.</p>
        <button className="primary" type="button" onClick={openProfiles}>Open family profiles</button>
      </div>}
    {household.ready && !voting && <RewardHistory household={household} week={week} />}
  </section>
}
