import { useState } from 'react'
import type { FormEvent } from 'react'
import { dateKey, shift, weekStart } from './family'
import { DailyRecipeCard } from './recipe'

export const mealSlots = ['Breakfast', 'Lunch', 'Dinner'] as const
type MealSlot = typeof mealSlots[number]
export type MealPlan = Record<string, Partial<Record<MealSlot, string>>>

export function MealSummary({ meals, date }: { meals: MealPlan; date: Date }) {
  const day = meals[dateKey(date)]
  return day ? <dl className="meal-summary">{mealSlots.filter(slot => day[slot]).map(slot =>
    <div key={slot}><dt>{slot}</dt><dd>{day[slot]}</dd></div>)}</dl>
    : <p className="widget-meta">No meals planned for today.</p>
}

export function MealsPage({ today, meals, update }: {
  today: Date; meals: MealPlan; update: (change: (previous: MealPlan) => MealPlan) => void
}) {
  const [date, setDate] = useState(today)
  const key = dateKey(date)
  const week = weekStart(date)
  const days = Array.from({ length: 7 }, (_, index) => shift(week, index))
  const [savedDay, setSavedDay] = useState('')

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const entries: MealPlan[string] = {}
    for (const slot of mealSlots) {
      const value = String(fields.get(slot) ?? '').trim()
      if (value) entries[slot] = value
    }
    update(previous => {
      const next = { ...previous }
      if (Object.keys(entries).length) next[key] = entries
      else delete next[key]
      return next
    })
    setSavedDay(key)
  }

  return <section className="app-panel meals-page">
    <div className="widget-heading"><h1>Meal planner</h1><div className="view-picker">
      <button className="quiet icon" aria-label="Previous meal plan week" onClick={() => setDate(shift(date, -7))}>‹</button>
      <button className="quiet" onClick={() => setDate(today)}>Today</button>
      <button className="quiet icon" aria-label="Next meal plan week" onClick={() => setDate(shift(date, 7))}>›</button>
    </div></div>
    <nav className="meal-week" aria-label="Meal plan dates">
      {days.map(day => <button className="chip" key={dateKey(day)} aria-pressed={dateKey(day) === key} onClick={() => setDate(day)}>
        <span>{day.toLocaleDateString(undefined, { weekday: 'short' })}</span><strong>{day.getDate()}</strong>
        <span>{Object.keys(meals[dateKey(day)] ?? {}).length} planned</span>
      </button>)}
    </nav>
    <div className="meals-content">
    <form className="meal-form" key={key} onSubmit={save} onChange={() => setSavedDay('')}>
      <h2>{date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</h2>
      {mealSlots.map(slot => <label key={slot}>{slot}<input name={slot} maxLength={160} defaultValue={meals[key]?.[slot] ?? ''} /></label>)}
      <div className="view-picker"><button className="primary" type="submit">Save meals</button>
        {savedDay === key && <p role="status">Meal plan saved.</p>}</div>
    </form>
      <DailyRecipeCard today={today} />
    </div>
  </section>
}
