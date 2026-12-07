import { useState } from 'react'
import type { FormEvent } from 'react'
import { familyWeek, personWeekKey, rewardChoices, rewardCheckCount, weekThrough } from './household-types'
import type { Household } from './household-data'
import type { ChoreReward } from './household-types'
import { readAppearance } from './appearance'
import { AppearanceFields, AppearanceIcon } from './appearance-picker'

export function ChoreRewards({ household, today }: { household: Household; today: Date }) {
  const members = household.profiles.filter(profile => profile.id !== 'Everyone')
  const [person, setPerson] = useState(members[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const week = household.week ?? familyWeek(today)
  const goal = household.record('rewards', person)
  const stamp = (day: string) => new Date(day + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

  async function save(value: ChoreReward | null) {
    if (!person || busy) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await household.change([{ group: 'rewards', key: person, value }])
      setMessage(value ? 'Weekly goal saved.' : 'Weekly goal removed.')
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not update this reward.')
    } finally { setBusy(false) }
  }
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const title = String(fields.get('reward') ?? '').trim()
    const choices = fields.getAll('choice').map(value => String(value).trim()).filter(Boolean)
    if (new Set([title, ...choices].map(choice => choice.toLowerCase())).size !== choices.length + 1) {
      setError('Enter a different name for each reward choice.')
      return
    }
    if (title) void save({ title, choices, goal: Number(fields.get('goal')), appearance: readAppearance(fields) })
  }
  return <section className="household-panel reward-panel" aria-labelledby="rewards-title">
    <div className="widget-heading"><h2 id="rewards-title">Chore rewards</h2><span className="widget-meta">{stamp(week)} – {stamp(weekThrough(week))}</span></div>
    <div className="reward-grid">
      {members.map(profile => {
        const target = household.record('rewards', profile.id)
        const claim = household.record('rewardClaims', personWeekKey(profile.id, week))
        if (!target && !claim) return null
        const count = rewardCheckCount(household.choreChecks, profile.id, week)
        return <article key={profile.id} className={'organizer-card tone-' + profile.color} data-appearance={target?.appearance?.style}>
          <h3>{profile.name}</h3>
          {target && <>
            <p><AppearanceIcon appearance={target.appearance} />{rewardChoices(target).join(' · ')}</p>
            <progress aria-label={profile.name + ' reward progress'} value={Math.min(count, target.goal)} max={target.goal} />
            <p className="widget-meta">{count} of {target.goal} checkoffs{count >= target.goal && ' · Goal reached!'}</p>
          </>}
          {claim && <p><strong>Claimed</strong> · {claim.title}</p>}
        </article>
      })}
    </div>
    <details className="list-options">
      <summary>Set a weekly reward</summary>
      <label>Family member<select value={person} onChange={event => setPerson(event.target.value)} disabled={busy}>
        {members.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
      </select></label>
      <form key={person + ':' + household.version('rewards', person)} className="household-form" onSubmit={onSubmit}>
        <label>Reward<input name="reward" maxLength={100} required defaultValue={goal?.title} placeholder="Choose Friday’s movie" disabled={busy} /></label>
        <label>Second choice (optional)<input name="choice" maxLength={100} defaultValue={goal?.choices?.[0]} disabled={busy} /></label>
        <label>Third choice (optional)<input name="choice" maxLength={100} defaultValue={goal?.choices?.[1]} disabled={busy} /></label>
        <label>Weekly checkoffs<input name="goal" type="number" min="1" max="100" required defaultValue={goal?.goal ?? 5} disabled={busy} /></label>
        <AppearanceFields initial={goal?.appearance} disabled={busy} />
        <button type="submit" className="primary" disabled={busy || !household.ready || !person}>Save reward</button>
        {goal && <button type="button" className="quiet" onClick={() => void save(null)} disabled={busy}>Remove goal</button>}
      </form>
      <p className="widget-meta">One point per completed chore or routine task. The next week starts Sunday.</p>
    </details>
    {message && <p role="status" className="feed-status">{message}</p>}
    {error && <p role="alert" className="event-error">{error}</p>}
  </section>
}
