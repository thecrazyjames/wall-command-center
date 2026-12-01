import { choreDone, choreDue, people, repeatLabel } from './family'
import type { Chore } from './family'

export function ChoreColumns({ chores, today, open, toggle }: {
  chores: Chore[]; today: Date; open: (chore: Chore) => void; toggle: (id: string) => void
}) {
  if (!chores.length) return <p className="widget-meta">No chores to show.</p>

  return <div className="organizer-grid">
    {people.map(member => {
      const assigned = chores.filter(chore => chore.person === member.name)
      if (!assigned.length) return null
      const due = assigned.filter(chore => choreDue(chore, today))
      const done = due.filter(chore => choreDone(chore, today)).length
      return <section className={'organizer-card tone-' + member.color} key={member.name} aria-label={member.name + ' chores'}>
        <div className="organizer-card-title">
          <span className={'avatar ' + member.color} aria-hidden="true">{member.initial}</span>
          <h2>{member.name}</h2>
        </div>
        <div className="organizer-progress">
          <p>{due.length ? done + ' of ' + due.length + ' done today' : 'Nothing due today'}</p>
          {due.length > 0 && <progress aria-label={member.name + ' chores completed'} value={done} max={due.length} />}
        </div>
        <ul className="chore-list">
          {assigned.map(chore => <li key={chore.id} className={choreDone(chore, today) ? 'done' : undefined}>
            <button className="chore-edit" onClick={() => open(chore)}>
              <strong>{chore.title}</strong>
              {chore.repeat && <span>{repeatLabel(chore)}</span>}
            </button>
            <label className="check">
              <input type="checkbox" aria-label={chore.title} checked={choreDone(chore, today)}
                disabled={!choreDue(chore, today)} onChange={() => toggle(chore.id)} />
            </label>
          </li>)}
        </ul>
      </section>
    })}
  </div>
}
