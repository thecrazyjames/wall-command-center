import { useEffect, useRef, useState } from 'react'
import { dateString, defaultProfiles, emptyHousehold, mealSlots, orderedTodos, todoId, todoKey } from './household-types'
import type { HouseholdChange, HouseholdGroup, HouseholdSnapshot, HouseholdValues, MealPlan, MealSlot, PlannedMeal, Todo, TodoList } from './household-types'
import type { Chore } from './family'
import { catalogItems } from './grocery-catalog'

const initial: HouseholdSnapshot = { revision: 0, records: emptyHousehold() }
const importKeys = { lists: 'family-board.shared-todos-import.v1', mealsAndChores: 'family-board.shared-import.v1' }
type ImportScope = keyof typeof importKeys
const importScopes = ['lists', 'mealsAndChores'] as const
const route = '/api/household'

function stored<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback } catch { return fallback }
}

function readLocal(scope: ImportScope): HouseholdChange[] {
  const changes: HouseholdChange[] = []
  if (scope === 'lists') {
    const lists = stored<TodoList[]>('family-board.todos.v1', [])
    for (const list of Array.isArray(lists) ? lists : []) {
      if (!todoId(list?.id) || typeof list.name !== 'string' || !list.name.trim() || list.name.length > 60) continue
      changes.push({ group: 'todoLists', key: list.id, value: { id: list.id, name: list.name } })
      for (const item of Array.isArray(list.items) ? list.items : []) {
        if (!todoId(item?.id) || typeof item.text !== 'string' || !item.text.trim() || item.text.length > 160 || typeof item.done !== 'boolean') continue
        changes.push({ group: 'todoItems', key: todoKey(list.id, item.id), value: { id: item.id, text: item.text, done: item.done } })
      }
    }
    return changes
  }
  const chores = stored<Chore[]>('family-board.chores.v1', [])
  for (const chore of Array.isArray(chores) ? chores : []) {
    if (chore?.id && chore.title?.trim() && typeof chore.done === 'boolean') changes.push({ group: 'chores', key: chore.id, value: chore })
  }
  for (const [date, day] of Object.entries(stored<MealPlan>('family-board.meals.v1', {}))) {
    if (!dateString(date)) continue
    for (const slot of mealSlots) {
      const value = day?.[slot]
      if (value) changes.push({ group: 'meals', key: date + ':' + slot, value })
    }
  }
  return changes
}

async function request(path: string, signal: AbortSignal, changes?: HouseholdChange[]) {
  const response = await fetch(route + path, {
    signal, ...(changes && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ changes }) }),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data?.records) {
    throw Object.assign(new Error(data?.error ?? 'The shared household board is unavailable. Try again.'), { snapshot: data?.snapshot as HouseholdSnapshot | undefined })
  }
  return data as HouseholdSnapshot
}

async function migrate(scope: ImportScope, signal?: AbortSignal, apply?: (snapshot: HouseholdSnapshot) => void) {
  const changes = readLocal(scope)
  for (let index = 0; index < changes.length; index += 10) {
    const timeout = AbortSignal.timeout(10_000)
    const snapshot = await request('/import', signal ? AbortSignal.any([timeout, signal]) : timeout, changes.slice(index, index + 10))
    if (!signal?.aborted) apply?.(snapshot)
  }
  if (!signal?.aborted) {
    try { localStorage.setItem(importKeys[scope], 'true') } catch { /* The import is safe to repeat. */ }
  }
  return changes.length
}

function values<T>(rows: Record<string, { value: T | null }>) {
  return Object.values(rows).flatMap(row => row.value === null ? [] : [row.value])
}

export function useHousehold() {
  const [snapshot, setSnapshot] = useState(initial)
  const [ready, setReady] = useState(false)
  const [syncError, setSyncError] = useState('')
  const [importError, setImportError] = useState('')
  const latest = useRef<HouseholdSnapshot | undefined>(undefined)

  function apply(next: HouseholdSnapshot) {
    if (!latest.current || next.revision > latest.current.revision ||
      next.revision === latest.current.revision && (next.week ?? '') > (latest.current.week ?? '')) {
      latest.current = next
      setSnapshot(next)
    }
    setReady(true)
  }

  useEffect(() => {
    const controller = new AbortController()
    let pending = false
    let checkedImport = false
    async function refresh() {
      if (pending || document.hidden) return
      pending = true
      try {
        if (!checkedImport) {
          checkedImport = true
          if (['127.0.0.1', 'localhost'].includes(location.hostname)) {
            for (const scope of importScopes) {
              if (controller.signal.aborted) return
              let imported = false
              try { imported = localStorage.getItem(importKeys[scope]) === 'true' } catch { /* Storage is optional. */ }
              if (!imported) {
                try { await migrate(scope, controller.signal, apply) }
                catch {
                  if (!controller.signal.aborted) setImportError('Could not import all saved household data. Retry from Settings → Family profiles.')
                }
              }
            }
          }
        }
        const next = await request('', AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]))
        if (!controller.signal.aborted) { apply(next); setSyncError('') }
      } catch (error) {
        if (!controller.signal.aborted) setSyncError(error instanceof Error && error.name === 'Error'
          ? error.message : 'Could not refresh the shared household board.')
      } finally { pending = false }
    }
    void refresh()
    const timer = window.setInterval(refresh, 4_000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])

  function version(group: HouseholdGroup, key: string) {
    const rows = snapshot.records[group] ?? {}
    return Object.hasOwn(rows, key) ? rows[key].version : 0
  }

  async function change(changes: HouseholdChange[]) {
    if (!changes.length) return
    try {
      apply(await request('', AbortSignal.timeout(10_000),
        changes.map(edit => ({ ...edit, expected: edit.expected ?? version(edit.group, edit.key) }))))
    } catch (error) {
      const next = (error as { snapshot?: HouseholdSnapshot }).snapshot
      if (next) apply(next)
      throw error
    }
  }

  const records = snapshot.records
  const tasks = new Map<string, Todo[]>()
  for (const [key, row] of Object.entries(records.todoItems ?? {})) {
    if (!row.value) continue
    const listId = key.split(':', 1)[0]
    const items = tasks.get(listId) ?? []
    items.push(row.value)
    tasks.set(listId, items)
  }
  const lists: TodoList[] = values(records.todoLists).map(list => ({
    ...list, items: orderedTodos(tasks.get(list.id) ?? [], records.todoOrders?.[list.id]?.value),
  }))
  const meals: MealPlan = {}
  for (const [key, row] of Object.entries(records.meals)) {
    if (row.value === null) continue
    const [date, slot] = key.split(':')
    const day = (meals[date] ??= {})
    day[slot as MealSlot] = row.value
  }

  async function updateMeals(date: string, edits: Partial<Record<MealSlot, PlannedMeal | null>>, expected?: Partial<Record<MealSlot, number>>) {
    await change(mealSlots.flatMap(slot => {
      const value = edits[slot]
      return value === undefined ? [] : [{ group: 'meals', key: date + ':' + slot, value, expected: expected?.[slot] }]
    }))
  }

  function record<K extends HouseholdGroup>(group: K, key: string) {
    const rows = records[group] ?? {}
    return Object.hasOwn(rows, key) ? rows[key].value as HouseholdValues[K] | null : null
  }

  async function importDevice() {
    let count = 0
    for (const scope of importScopes) count += await migrate(scope, undefined, apply)
    setImportError('')
    return count
  }

  return { ready, week: snapshot.week, loading: !ready && !syncError, syncError: syncError || importError, lists, meals, chores: values(records.chores),
    catalog: catalogItems(Object.entries(records.staples).map(([id, row]) => [id, row.value])),
    maintenance: values(records.maintenance), version, record, change, updateMeals,
    templates: values(records.templates ?? {}), favorites: values(records.favorites ?? {}),
    activityIdeas: values(records.activityIdeas ?? {}),
    rewardClaims: Object.entries(records.rewardClaims ?? {}).flatMap(([key, row]) =>
      row.value ? [{ key, person: key.slice(0, -11), week: key.slice(-10), ...row.value }] : []),
    choreChecks: Object.entries(records.choreChecks ?? {}).flatMap(([key, row]) => row.value ? [{ date: key.slice(-10), ...row.value }] : []),
    profiles: [...defaultProfiles.map(profile => records.profiles[profile.id]?.value ?? profile),
      ...values(records.profiles).filter(profile => !defaultProfiles.some(base => base.id === profile.id))],
    importDevice,
  }
}

export type Household = ReturnType<typeof useHousehold>
