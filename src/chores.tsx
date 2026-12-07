import { choreDone, choreDue, repeatLabel } from './family'
import type { Chore } from './family'
import { routines } from './family'
import { useState } from 'react'
import type { Profile } from './household-types'

export function ChoreColumns({ chores, profiles, today, open, toggle }: {
  chores: Chore[]; profiles: Profile[]; today: Date; open: (chore: Chore) => void; toggle: (id: string) => void
}) {
  if (!chores.length) return <p className="widget-meta">No chores to show.</p>

  return <div className="organizer-grid">
    {profiles.map(member => {
      const assigned = chores.filter(chore => chore.person === member.id || member.id === 'Everyone' && !profiles.some(profile => profile.id === chore.person))
      if (!assigned.length) return null
      const due = assigned.filter(chore => choreDue(chore, today))
      const done = due.filter(chore => choreDone(chore, today)).length
      return <section className={'organizer-card tone-' + member.color} key={member.id} aria-label={member.name + ' chores'}>
        <div className="organizer-card-title">
          <span className={'avatar ' + member.color} aria-hidden="true">{member.name.slice(0, 1)}</span>
          <h2>{member.name}</h2>
        </div>
        <div className="organizer-progress">
          <p>{due.length ? done + ' of ' + due.length + ' done today' : 'Nothing due today'}</p>
          {due.length > 0 && <progress aria-label={member.name + ' chores completed'} value={done} max={due.length} />}
        </div>
        {[...routines, undefined].map(routine => {
          const group = assigned.filter(chore => chore.routine === routine)
          if (!group.length) return null
          return <div className="chore-group" key={routine ?? 'chores'}>
            {(routine || assigned.length !== group.length) && <h3>{routine ? routine + ' routine' : 'Other chores'}</h3>}
            <ul className="chore-list">
              {group.map(chore => <li key={chore.id} className={choreDone(chore, today) ? 'done' : undefined}>
                <div className="chore-name">
                  <strong>{chore.title}</strong>
                  {chore.repeat && !routine && <span>{repeatLabel(chore)}</span>}
                </div>
                <label className="check">
                  <input type="checkbox" aria-label={chore.title} checked={choreDone(chore, today)}
                    disabled={!choreDue(chore, today)} onChange={() => toggle(chore.id)} />
                </label>
                <button type="button" className="quiet" aria-label={'Edit ' + chore.title} onClick={() => open(chore)}>Edit</button>
              </li>)}
            </ul>
          </div>
        })}
      </section>
    })}
  </div>
}

export function ChoreSchedule({ chore, today }: { chore: Chore; today: Date }) {
  const [routine, setRoutine] = useState<string>(chore.routine ?? '')
  const [repeat, setRepeat] = useState<string>(chore.repeat ?? '')
  return <>
    <label>Routine<select name="routine" value={routine} onChange={event => setRoutine(event.target.value)}>
      <option value="">Other chores</option>
      {routines.map(option => <option key={option}>{option}</option>)}
    </select></label>
    {routine ? <p className="widget-meta">Routine tasks reset each day.</p> : <div className="form-row">
      <label>Repeat<select name="repeat" value={repeat} onChange={event => setRepeat(event.target.value)}>
        <option value="">Never</option><option value="daily">Daily</option><option value="weekly">Weekly</option>
      </select></label>
      {repeat === 'weekly' && <label>Day for weekly chores<select name="weekday" defaultValue={chore.weekday ?? today.getDay()}>
        {Array.from({ length: 7 }, (_, index) => <option key={index} value={index}>{new Date(2024, 0, 7 + index).toLocaleDateString(undefined, { weekday: 'long' })}</option>)}
      </select></label>}
    </div>}
  </>
}
