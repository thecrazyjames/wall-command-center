import { useState } from 'react'
import { LoadingStatus } from './loading-status'
import type { FormEvent } from 'react'
import { AppDialog } from './app-dialog'
import { DeleteRecord } from './delete-record'
import { dateKey, shift, weekStart } from './family'
import type { useGroceries } from './grocery-data'
import { DailyRecipeCard } from './recipe'
import { dateString, mealLabel as mealName, mealSlots } from './household-types'
import type { HouseholdChange, MealPlan, MealSlot, PlannedMeal, Recipe } from './household-types'
import type { Household } from './household-data'
export type { MealPlan } from './household-types'

export function MealSummary({ meals, date }: { meals: MealPlan; date: Date }) {
  const day = meals[dateKey(date)]
  return day ? <dl className="meal-summary">{mealSlots.filter(slot => day[slot]).map(slot =>
    <div key={slot}><dt>{slot}</dt><dd>{mealName(day[slot])}</dd></div>)}</dl>
    : <p className="widget-meta">No meals planned for today.</p>
}

function PlanRecipe({ recipe, date, initialSlot, meals, close, save }: {
  recipe: Recipe; date: Date; initialSlot: MealSlot; meals: MealPlan; close: () => void; save: (day: Date, slot: MealSlot) => Promise<void>
}) {
  const [day, setDay] = useState(dateKey(date))
  const [slot, setSlot] = useState(initialSlot)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const existing = meals[day]?.[slot]
  const replacing = existing && (typeof existing === 'string' || existing.id !== recipe.id)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const next = new Date(day + 'T12:00:00')
    if (busy || !Number.isFinite(next.getTime()) || dateKey(next) !== day) return
    setBusy(true)
    setError('')
    try { await save(next, slot) }
    catch (error) { setError(error instanceof Error ? error.message : 'Could not save this recipe.') }
    finally { setBusy(false) }
  }

  return <AppDialog labelledBy="meal-dialog-title" close={close} busy={busy}><form onSubmit={submit}>
    <h2 id="meal-dialog-title">Plan {recipe.name}</h2>
    <div className="form-row">
      <label>Date<input type="date" required value={day} onChange={event => setDay(event.target.value)} /></label>
      <label>Meal<select value={slot} onChange={event => setSlot(event.target.value as MealSlot)}>
        {mealSlots.map(option => <option key={option}>{option}</option>)}
      </select></label>
    </div>
    {replacing && <p className="widget-meta">Replace {mealName(existing)} for this meal?</p>}
    {error && <p role="alert" className="event-error">{error}</p>}
    <div className="dialog-actions">
      <button className="quiet" type="button" onClick={close} disabled={busy}>Cancel</button>
      <button className="primary" type="submit" disabled={busy}>{replacing ? 'Replace meal' : 'Save to meal plan'}</button>
    </div>
  </form></AppDialog>
}

function RecipeGroceries({ review, groceries, close, added }: {
  review: { name: string; ingredients: string[] }; groceries: ReturnType<typeof useGroceries>; close: () => void; added: (count: number) => void
}) {
  const [ingredients, setIngredients] = useState(() => {
    const listed = new Set(groceries.list?.items.filter(item => !item.done).map(item => item.text.trim().toLowerCase()))
    return review.ingredients.map(text => {
      const alreadyListed = listed.has(text.trim().toLowerCase())
      return { id: crypto.randomUUID(), text, selected: !alreadyListed, alreadyListed, added: false }
    })
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const selected = ingredients.filter(item => item.selected && !item.added)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || !selected.length) return
    setSaving(true)
    setError('')
    let done = ingredients.filter(item => item.added).length
    try {
      for (let index = 0; index < selected.length; index += 20) {
        const items = selected.slice(index, index + 20).map(({ id, text }) => ({ id, text }))
        await groceries.change('POST', '/batch', { items })
        done += items.length
        const ids = new Set(items.map(item => item.id))
        setIngredients(previous => previous.map(item => ids.has(item.id) ? { ...item, added: true } : item))
      }
      added(done)
    } catch {
      setError(done ? `${done} added. Check the connection and retry the remaining ingredients.`
        : 'Could not add the ingredients. Check the connection and try again.')
      setSaving(false)
    }
  }

  return <AppDialog labelledBy="meal-dialog-title" close={close} busy={saving}><form onSubmit={submit}>
    <div>
      <h2 id="meal-dialog-title">Review groceries</h2>
      <p className="widget-meta">{review.name} · Uncheck what you already have.</p>
    </div>
    <ul className="todo-items ingredient-checklist">{ingredients.map(item => <li key={item.id}>
      <label><input type="checkbox" checked={item.selected} disabled={saving || item.added} onChange={event => {
        const selected = event.target.checked
        setIngredients(previous => previous.map(ingredient => ingredient.id === item.id ? { ...ingredient, selected } : ingredient))
      }} /><span>{item.text}{(item.alreadyListed || item.added) && <small className="widget-meta">{item.added ? 'Added' : 'Already on Shared Groceries'}</small>}</span></label>
    </li>)}</ul>
    {error && <p role="alert" className="event-error">{error}</p>}
    <div className="dialog-actions">
      <button className="quiet" type="button" disabled={saving} onClick={close}>Cancel</button>
      <button className="primary" type="submit" disabled={saving || !selected.length}>
        {saving ? 'Adding…' : `Add ${selected.length} to groceries`}
      </button>
    </div>
  </form></AppDialog>
}

function WeekRotation({ household, target, onCopy, review }: {
  household: Household; target: Date; onCopy: (notice: string) => void
  review: (items: { name: string; ingredients: string[] }) => void
}) {
  const [from, setFrom] = useState(dateKey(shift(target, -7)))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { meals } = household
  const source = dateString(from) ? weekStart(new Date(from + 'T12:00:00')) : null
  const changes: HouseholdChange[] = []
  const ingredients = new Map<string, string>()
  for (let index = 0; index < 7; index++) {
    const day = dateKey(shift(target, index))
    const entries = source ? meals[dateKey(shift(source, index))] : undefined
    for (const slot of mealSlots) {
      const planned = meals[day]?.[slot]
      if (typeof planned === 'object') {
        for (const ingredient of planned.ingredients) ingredients.set(ingredient.trim().toLowerCase(), ingredient)
      }
      if (!planned && entries?.[slot]) changes.push({ group: 'meals', key: day + ':' + slot, value: entries[slot] })
    }
  }
  async function copy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !household.ready || !changes.length) return
    setBusy(true)
    setError('')
    try {
      await household.change(changes)
      onCopy(changes.length === 1 ? 'Copied 1 meal into this week.' : `Copied ${changes.length} meals into this week.`)
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'Could not copy the meals.') }
    finally { setBusy(false) }
  }
  return <details className="household-panel">
    <summary>Meal rotation</summary>
    <form className="household-form" onSubmit={copy}>
      <label>Pick a date in the week to copy<input type="date" value={from} max={dateKey(shift(target, -1))}
        onChange={event => { setFrom(event.target.value); setError('') }} required disabled={busy} /></label>
      <button className="primary" type="submit" disabled={!changes.length || busy || !household.ready}>Copy to this week</button>
      <button className="quiet" type="button" disabled={!ingredients.size || busy} onClick={() => review({
        name: 'Meals this week', ingredients: [...ingredients.values()],
      })}>Review this week’s groceries</button>
    </form>
    <p className="widget-meta">Copying fills empty meal slots. {changes.length ? changes.length + ' available to copy.' : 'No meals available to copy from this week.'}</p>
    {error && <p role="alert" className="event-error">{error}</p>}
  </details>
}

export function MealsPage({ today, household, groceries }: {
  today: Date; household: Household
  groceries: ReturnType<typeof useGroceries>
}) {
  const { meals, ready, updateMeals, version } = household
  const [date, setDate] = useState(today)
  const key = dateKey(date)
  const week = weekStart(date)
  const days = Array.from({ length: 7 }, (_, index) => shift(week, index))
  const [notice, setNotice] = useState('')
  const [plan, setPlan] = useState<{ recipe: Recipe; slot: MealSlot }>()
  const [review, setReview] = useState<{ name: string; ingredients: string[] }>()
  const [draft, setDraft] = useState<Partial<Record<MealSlot, { text: string; version: number }>>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [favoriteBusy, setFavoriteBusy] = useState(false)
  const [favoriteError, setFavoriteError] = useState('')
  const [favoriteEditor, setFavoriteEditor] = useState<{ recipe: Recipe; expected: number }>()
  const [deletingMeal, setDeletingMeal] = useState<{ slot: MealSlot; name: string; expected: number }>()

  async function renameFavorite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('name') ?? '').trim()
    if (!favoriteEditor || !name || favoriteBusy) return
    setFavoriteBusy(true)
    setFavoriteError('')
    try {
      const { recipe, expected } = favoriteEditor
      await household.change([{ group: 'favorites', key: recipe.id, expected, value: { ...recipe, name } }])
      setFavoriteEditor(undefined)
      setNotice('Favorite renamed.')
    } catch (problem) {
      setFavoriteError(problem instanceof Error ? problem.message : 'Could not save the favorite.')
    } finally { setFavoriteBusy(false) }
  }

  async function deleteMeal() {
    if (!deletingMeal || busy) return
    const { slot, expected } = deletingMeal
    setBusy(true)
    setError('')
    try {
      await updateMeals(key, { [slot]: null }, { [slot]: expected })
      setDraft(previous => ({ ...previous, [slot]: undefined }))
      setDeletingMeal(undefined)
      setNotice(slot + ' removed from the meal plan.')
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not delete the meal.')
    } finally { setBusy(false) }
  }

  function favoriteButton(recipe: Recipe) {
    const saved = Boolean(household.record('favorites', recipe.id))
    return <button className="quiet" type="button" aria-pressed={saved} aria-label={(saved ? 'Remove favorite ' : 'Save favorite ') + recipe.name}
      disabled={!ready || favoriteBusy} onClick={async () => {
        setFavoriteBusy(true)
        setFavoriteError('')
        try {
          await household.change([{ group: 'favorites', key: recipe.id, value: saved ? null : recipe }])
          setNotice(saved ? recipe.name + ' removed from favorites.' : recipe.name + ' saved to favorites.')
        } catch (problem) {
          setFavoriteError(problem instanceof Error ? problem.message : 'Could not update the favorite.')
        } finally { setFavoriteBusy(false) }
      }}>{saved ? 'Remove favorite' : 'Save favorite'}</button>
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !ready) return
    const entries: Partial<Record<MealSlot, PlannedMeal | null>> = {}
    const expected: Partial<Record<MealSlot, number>> = {}
    for (const slot of mealSlots) {
      const entry = draft[slot]
      if (!entry) continue
      const value = entry.text.trim()
      const existing = meals[key]?.[slot]
      if (value !== mealName(existing)) entries[slot] = value || null
      expected[slot] = entry.version
    }
    setBusy(true)
    setError('')
    try {
      await updateMeals(key, entries, expected)
      setDraft({})
      setNotice('Meal plan saved.')
    } catch (error) { setError(error instanceof Error ? error.message : 'Could not save meals.') }
    finally { setBusy(false) }
  }

  async function saveRecipe(day: Date, slot: MealSlot) {
    if (!plan) return
    const target = dateKey(day)
    const { recipe } = plan
    await updateMeals(target, { [slot]: recipe }, { [slot]: version('meals', target + ':' + slot) })
    setDraft(previous => target !== key ? {} : { ...previous, [slot]: undefined })
    setDate(day)
    setPlan(undefined)
    setNotice('Recipe saved for ' + day.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) + '.')
  }

  function jump(day: Date) {
    if (busy) return
    setNotice('')
    setDraft({})
    setError('')
    setDate(day)
  }

  return <section className="app-panel meals-page">
    <div className="widget-heading"><h1>Meal planner</h1><div className="view-picker">
      <button className="quiet icon" aria-label="Previous meal plan week" onClick={() => jump(shift(date, -7))}>‹</button>
      <button className="quiet" onClick={() => jump(today)}>Today</button>
      <button className="quiet icon" aria-label="Next meal plan week" onClick={() => jump(shift(date, 7))}>›</button>
    </div></div>
    <nav className="meal-week" aria-label="Meal plan dates">
      {days.map(day => {
        const dayKey = dateKey(day)
        const dinner = mealName(meals[dayKey]?.Dinner)
        return <button className="chip" key={dayKey} aria-pressed={dayKey === key} onClick={() => jump(day)}>
          <span>{day.toLocaleDateString(undefined, { weekday: 'short' })}</span><strong>{day.getDate()}</strong>
          <span className="meal-week-summary" title={dinner || undefined}>{dinner || Object.keys(meals[dayKey] ?? {}).length + ' planned'}</span>
        </button>
      })}
    </nav>
    <div role="status" className={notice ? 'feed-status' : 'meal-notice-empty'}>{notice}</div>
    {favoriteError && !favoriteEditor && <p role="alert" className="event-error">{favoriteError}</p>}
    <WeekRotation key={dateKey(week)} household={household} target={week} onCopy={setNotice} review={setReview} />
    <details className="household-panel">
      <summary>Recipe favorites</summary>
      {household.favorites.length ? <ul className="household-items">{household.favorites.map(recipe => <li className="household-tile" key={recipe.id}>
        <div><strong>{recipe.name}</strong><p className="widget-meta">{recipe.category}</p>
          {recipe.instructions && <details><summary>Cooking instructions</summary><p className="recipe-instructions">{recipe.instructions}</p></details>}
        </div>
        <div className="view-picker">
          <button className="primary" type="button" aria-label={'Plan ' + recipe.name}
            onClick={() => setPlan({ recipe, slot: recipe.category === 'Breakfast' ? 'Breakfast' : 'Dinner' })}>Plan recipe</button>
          <button className="quiet" type="button" aria-label={'Review groceries for favorite ' + recipe.name} onClick={() => setReview(recipe)}>Review groceries</button>
          <button className="quiet" type="button" aria-label={'Edit favorite ' + recipe.name} disabled={!ready || favoriteBusy}
            onClick={() => { setFavoriteError(''); setFavoriteEditor({ recipe, expected: version('favorites', recipe.id) }) }}>Edit</button>
          {favoriteButton(recipe)}
        </div>
      </li>)}</ul> : <p className="widget-meta">Save a recipe to find it here again.</p>}
    </details>
    <div className="meals-content">
    <form className="meal-form" key={key} onSubmit={save} onChange={() => setNotice('')}>
      <h2>{date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</h2>
      {household.loading && <LoadingStatus label="Loading meal plan…" />}
      {mealSlots.map(slot => {
        const meal = meals[key]?.[slot]
        const recipe = typeof meal === 'object' ? meal : undefined
        return <div className="meal-slot" key={slot}>
          <label>{slot}<input name={slot} maxLength={160} disabled={!ready || busy}
            value={draft[slot]?.text ?? mealName(meal)} onChange={event => {
              const text = event.target.value
              setDraft(previous => ({ ...previous, [slot]: { text, version: previous[slot]?.version ?? version('meals', key + ':' + slot) } }))
            }} /></label>
          {meal && <button className="quiet" type="button" aria-label={'Delete planned ' + slot.toLowerCase()} disabled={!ready || busy}
            onClick={() => {
              setError('')
              setDeletingMeal({ slot, name: mealName(meal), expected: version('meals', key + ':' + slot) })
            }}>Delete {slot.toLowerCase()}</button>}
          {recipe && <div className="planned-recipe">
            <button className="quiet" type="button" aria-label={'Review groceries for ' + recipe.name}
              onClick={() => setReview(recipe)}>Review groceries</button>
            {favoriteButton(recipe)}
            {recipe.instructions && <details><summary>Cooking instructions</summary>
              <p className="recipe-instructions">{recipe.instructions}</p>
            </details>}
          </div>}
        </div>
      })}
      {error && !deletingMeal && <p role="alert" className="event-error">{error}</p>}
      <div className="view-picker">
        <button className="primary" type="submit" disabled={!ready || busy || !Object.values(draft).some(Boolean)}>{busy ? 'Saving meals…' : 'Save meals'}</button>
        {Object.values(draft).some(Boolean) && <button className="quiet" type="button" disabled={busy}
          onClick={() => { setDraft({}); setError('') }}>Discard edits</button>}
      </div>
    </form>
      <DailyRecipeCard today={today} onPlan={(recipe, slot) => setPlan({ recipe, slot })} favorite={favoriteButton} />
    </div>
    {favoriteEditor && <AppDialog labelledBy="favorite-editor-title" close={() => setFavoriteEditor(undefined)} busy={favoriteBusy}>
      <form onSubmit={renameFavorite}>
        <h2 id="favorite-editor-title">Edit favorite recipe</h2>
        <label>Saved name<input name="name" defaultValue={favoriteEditor.recipe.name} maxLength={160} required autoFocus /></label>
        {favoriteError && <p role="alert" className="event-error">{favoriteError}</p>}
        <div className="dialog-actions">
          <button className="quiet" type="button" disabled={favoriteBusy}
            onClick={() => { setFavoriteEditor(undefined); setFavoriteError('') }}>Cancel</button>
          <button className="primary" type="submit" disabled={favoriteBusy}>Save favorite</button>
        </div>
      </form>
    </AppDialog>}
    {deletingMeal && <DeleteRecord title="planned meal" busy={busy} error={error}
      close={() => { setDeletingMeal(undefined); setError('') }} remove={() => void deleteMeal()}>
      “{deletingMeal.name}” will be removed from {deletingMeal.slot.toLowerCase()} on {date.toLocaleDateString()}.
    </DeleteRecord>}
    {plan && <PlanRecipe recipe={plan.recipe} date={date} initialSlot={plan.slot} meals={meals} close={() => setPlan(undefined)} save={saveRecipe} />}
    {review && <RecipeGroceries review={review} groceries={groceries} close={() => setReview(undefined)} added={count => {
      setReview(undefined)
      setNotice(count === 1 ? '1 ingredient added to Shared Groceries.' : `${count} ingredients added to Shared Groceries.`)
    }} />}
  </section>
}
