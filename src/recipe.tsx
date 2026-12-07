import { useEffect, useState } from 'react'
import { LoadingStatus } from './loading-status'
import type { ReactNode } from 'react'
import { dateKey, shift } from './family'

import type { Recipe } from './household-types'
type DailyRecipe = { date: string; recipe: Recipe; yesterdayId?: string }

const recipeCategories = {
  Breakfast: ['Breakfast'],
  Lunch: ['Starter', 'Seafood', 'Pasta', 'Vegan', 'Vegetarian'],
  Dinner: ['Beef', 'Chicken', 'Goat', 'Lamb', 'Pork', 'Seafood', 'Pasta', 'Vegan', 'Vegetarian'],
} as const
export type MealType = keyof typeof recipeCategories

const storageKey = 'family-board.daily-recipe.v2'
const typeKey = 'family-board.recipe-type'
const mealDb = 'https://www.themealdb.com'
const apiRoot = mealDb + '/api/json/v1/1/'
const maxIngredients = 9
const pending = new Map<string, Promise<Recipe>>()
const sessionRecipes = new Map<MealType, DailyRecipe>()
const categoryIds = new Map<string, Promise<string[]>>()

function readRecipe(type: MealType): DailyRecipe | undefined {
  const sessionRecipe = sessionRecipes.get(type)
  if (sessionRecipe) return sessionRecipe
  try {
    const stored = localStorage.getItem(storageKey + '.' + type)
    if (stored) {
      const entry = JSON.parse(stored) as DailyRecipe
      if (typeof entry?.date === 'string' && /^\d+$/.test(entry.recipe?.id ?? '') &&
        typeof entry.recipe.name === 'string' && Array.isArray(entry.recipe.ingredients)) return entry
    }
  } catch { /* The card also works with session-only storage. */ }
}

function mealImage(value: string) {
  try {
    const url = new URL(value)
    if (url.origin === mealDb && url.pathname.startsWith('/images/media/meals/')) return url.href
  } catch { /* A recipe may have no thumbnail. */ }
  return null
}

function cookingInstructions(meal: Record<string, unknown> | undefined) {
  return typeof meal?.strInstructions === 'string' ? meal.strInstructions.trim() : ''
}

function parseRecipe(meal: Record<string, unknown>): Recipe | undefined {
  const field = (name: string) => typeof meal[name] === 'string' ? meal[name].trim() : ''
  const id = field('idMeal')
  const name = field('strMeal')
  const category = field('strCategory')
  if (!/^\d+$/.test(id) || !name || !category || category.toLowerCase() === 'dessert') return
  const ingredients = Array.from({ length: 20 }, (_, index) => {
    const ingredient = field('strIngredient' + (index + 1))
    return ingredient ? [field('strMeasure' + (index + 1)), ingredient].filter(Boolean).join(' ') : ''
  }).filter(Boolean)
  if (!ingredients.length || ingredients.length > maxIngredients) return
  const hasThirdPartyImage = Boolean(field('strImageSource')) && !/^yes$/i.test(field('strCreativeCommonsConfirmed'))
  return { id, name, category, ingredients, instructions: cookingInstructions(meal), imageUrl: hasThirdPartyImage ? null : mealImage(field('strMealThumb')) }
}

function recipeForDay(saved: DailyRecipe | undefined, day: string) {
  const recipe = saved?.date === day ? saved.recipe : undefined
  return recipe && recipe.ingredients.length <= maxIngredients && recipe.imageUrl !== undefined ? recipe : undefined
}

async function fetchMeals(path: string, signal: AbortSignal) {
  const response = await fetch(apiRoot + path, { signal })
  if (!response.ok) throw new Error('Recipe request failed')
  const data = await response.json() as { meals?: Record<string, unknown>[] }
  return data.meals ?? []
}

function idsForCategory(category: string) {
  const cached = categoryIds.get(category)
  if (cached) return cached
  const request = fetchMeals('filter.php?c=' + encodeURIComponent(category), AbortSignal.timeout(8_000))
    .then(meals => meals.flatMap(meal => typeof meal.idMeal === 'string' && /^\d+$/.test(meal.idMeal) ? [meal.idMeal] : []))
    .catch(error => { categoryIds.delete(category); throw error })
  categoryIds.set(category, request)
  return request
}

function saveRecipe(type: MealType, entry: DailyRecipe) {
  const latest = readRecipe(type)
  if (latest && latest.date > entry.date) return
  sessionRecipes.set(type, entry)
  try { localStorage.setItem(storageKey + '.' + type, JSON.stringify(entry)) } catch { /* Keep the session copy. */ }
}

function getDailyRecipe(type: MealType, day: string, yesterday: string, skipId?: string) {
  const saved = readRecipe(type)
  const cached = recipeForDay(saved, day)
  if (cached && !skipId && typeof cached.instructions === 'string') return Promise.resolve(cached)
  const requestKey = type + ':' + day
  const inFlight = pending.get(requestKey)
  if (inFlight) return inFlight

  const request = (async () => {
    const yesterdayId = saved?.date === yesterday ? saved.recipe.id : saved?.date === day ? saved.yesterdayId : undefined
    if (cached && !skipId) {
      const [meal] = await fetchMeals('lookup.php?i=' + cached.id, AbortSignal.timeout(8_000))
      const recipe = { ...cached, instructions: cookingInstructions(meal) }
      saveRecipe(type, { date: day, recipe, yesterdayId })
      return recipe
    }
    const lists = await Promise.allSettled(recipeCategories[type].map(idsForCategory))
    const ids = [...new Set(lists.flatMap(list => list.status === 'fulfilled' ? list.value : []))]
      .filter(id => id !== yesterdayId && id !== skipId)
    const signal = AbortSignal.timeout(16_000)
    for (let attempt = 0; attempt < 12 && ids.length; attempt++) {
      const [id] = ids.splice(Math.floor(Math.random() * ids.length), 1)
      const [candidate] = await fetchMeals('lookup.php?i=' + id, signal)
      const recipe = candidate && parseRecipe(candidate)
      if (!recipe || !(recipeCategories[type] as readonly string[]).includes(recipe.category)) continue

      saveRecipe(type, { date: day, recipe, yesterdayId })
      return recipe
    }
    throw new Error('No suitable recipe found')
  })().finally(() => pending.delete(requestKey))

  pending.set(requestKey, request)
  return request
}

function initialMealType(): MealType {
  try {
    const saved = localStorage.getItem(typeKey)
    if (saved && Object.hasOwn(recipeCategories, saved)) return saved as MealType
  } catch { /* Start with dinner when storage is unavailable. */ }
  return 'Dinner'
}

export function DailyRecipeCard({ today, onPlan, favorite }: {
  today: Date; onPlan: (recipe: Recipe, mealType: MealType) => void; favorite: (recipe: Recipe) => ReactNode
}) {
  const day = dateKey(today)
  const yesterday = dateKey(shift(today, -1))
  const [mealType, setMealType] = useState(initialMealType)
  const [refresh, setRefresh] = useState<{ day: string; type: MealType; skipId?: string }>()
  const [result, setResult] = useState<{ date: string; type: MealType; recipe?: Recipe; loading?: boolean; failed?: boolean }>()
  const current = result?.date === day && result.type === mealType ? result : undefined

  useEffect(() => {
    let active = true
    const skipId = refresh?.day === day && refresh.type === mealType ? refresh.skipId : undefined
    const cached = recipeForDay(readRecipe(mealType), day)
    if (cached && !skipId && typeof cached.instructions === 'string') {
      setResult({ date: day, type: mealType, recipe: cached })
      return
    }
    setResult({ date: day, type: mealType, recipe: cached, loading: true })
    void getDailyRecipe(mealType, day, yesterday, skipId).then(
      recipe => { if (active) setResult({ date: day, type: mealType, recipe }) },
      () => { if (active) setResult({ date: day, type: mealType, recipe: cached, failed: true }) },
    )
    return () => { active = false }
  }, [day, yesterday, mealType, refresh])

  const recipe = current?.recipe
  const loading = !current || current.loading
  const imageUrl = !loading && recipe?.imageUrl ? mealImage(recipe.imageUrl) : null

  function tryAnother() {
    setResult({ date: day, type: mealType, recipe, loading: true })
    setRefresh({ day, type: mealType, skipId: recipe?.id })
  }

  return <aside className="daily-recipe" aria-labelledby="daily-recipe-title">
    <h2 id="daily-recipe-title">Recipe of the Day</h2>
    <label className="recipe-type">Meal type
      <select value={mealType} onChange={event => {
        const next = event.target.value as MealType
        setMealType(next)
        setRefresh(undefined)
        try { localStorage.setItem(typeKey, next) } catch { /* Use the choice for this session. */ }
      }}>
        {Object.keys(recipeCategories).map(type => <option key={type}>{type}</option>)}
      </select>
    </label>
    <div className="daily-recipe-photo" hidden={!imageUrl} role="img" aria-label={imageUrl ? recipe?.name : undefined}
      style={imageUrl ? { backgroundImage: 'url(' + JSON.stringify(imageUrl) + ')' } : undefined} />
    {recipe && <>
      <div><p className="widget-meta">{recipe.category}</p><h3>{recipe.name}</h3></div>
      <details key={recipe.id}>
        <summary>Ingredients ({recipe.ingredients.length})</summary>
        <ul>{recipe.ingredients.map((ingredient, index) => <li key={index}>{ingredient}</li>)}</ul>
      </details>
      {recipe.instructions && <details key={recipe.id + '-instructions'}>
        <summary>Cooking instructions</summary>
        <p className="recipe-instructions">{recipe.instructions}</p>
      </details>}
      <a className="recipe-directions" href={mealDb + '/meal/' + recipe.id} target="_blank" rel="noreferrer">Directions on TheMealDB <span className="widget-meta">(opens in a new tab)</span></a>
    </>}
    {loading && <LoadingStatus label={recipe ? 'Looking for another recipe…' : 'Looking up today’s recipe…'} />}
    {current?.failed && <p role="status">{recipe ? (refresh?.skipId ? 'Couldn’t find another recipe. Your current pick is still here.' : 'Cooking instructions couldn’t load. Use the recipe link for directions.') : 'Today’s recipe is unavailable.'}</p>}
    {(recipe || current?.failed) && <div className="recipe-actions">
      {recipe && <button className="primary" type="button" disabled={loading} onClick={() => onPlan(recipe, mealType)}>Plan this recipe</button>}
      {!loading && recipe && favorite(recipe)}
      <button className="quiet" type="button" disabled={loading}
        onClick={tryAnother}>{recipe ? 'Try another recipe' : 'Try again'}</button>
    </div>}
  </aside>
}
