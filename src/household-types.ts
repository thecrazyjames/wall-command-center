import { dateKey, people, shift, weekStart } from './family.js'
import type { Chore, Entry } from './family.js'
import type { CatalogItem } from './grocery-catalog.js'
import type { Appearance } from './appearance.js'

export const mealSlots = ['Breakfast', 'Lunch', 'Dinner'] as const
export type MealSlot = typeof mealSlots[number]
export type Recipe = { id: string; name: string; category: string; ingredients: string[]; instructions?: string; imageUrl?: string | null }
export type PlannedMeal = string | Recipe
export type MealPlan = Record<string, Partial<Record<MealSlot, PlannedMeal>>>

export const profileColors = ['violet', 'coral', 'blue', 'green', 'amber'] as const
export type Profile = { id: string; name: string; color: typeof profileColors[number]; child?: boolean }
export const defaultProfiles: Profile[] = people.map(person => ({ id: person.name, name: person.name, color: person.color }))
export const isChildProfile = (profile: Profile) => profile.child ?? profile.id === 'Kids'
export type Ride = { dropoff: string; pickup: string; reminder: number }
export type Maintenance = { id: string; title: string; due: string; days: number; completedOn?: string }
export type TodoDetails = { assignee?: string; due?: string; dueTime?: string; appearance?: Appearance }
export type Todo = { id: string; text: string; done: boolean } & TodoDetails
export type TodoList = { id: string; name: string; items: Todo[] }
export type ListTitle = Pick<TodoList, 'id' | 'name'>
export type ChecklistTemplate = { id: string; name: string; tasks: (Pick<Todo, 'text' | 'assignee' | 'appearance'>)[] }
export type ChoreCheck = { person: string }
export type ChoreReward = { goal: number; title: string; choices?: string[]; appearance?: Appearance }
export type RewardClaim = { title: string }
export type ActivityIdea = { id: string; title: string; person: string; week: string; appearance?: Appearance }
export type ActivityVote = { idea: string }
export const defaultBoardName = 'Family Board'
export const boardNameLimit = 18
export type HouseholdValues = {
  board: string
  meals: PlannedMeal; chores: Chore; profiles: Profile; rides: Ride; staples: CatalogItem; maintenance: Maintenance
  todoLists: ListTitle; todoItems: Todo; todoOrders: string[]; templates: ChecklistTemplate; favorites: Recipe
  choreChecks: ChoreCheck; rewards: ChoreReward; rewardClaims: RewardClaim
  activityIdeas: ActivityIdea; activityVotes: ActivityVote
}
export type HouseholdGroup = keyof HouseholdValues
export type HouseholdRecords = { [K in HouseholdGroup]: Record<string, { value: HouseholdValues[K] | null; version: number }> }
export type HouseholdChange = { [K in HouseholdGroup]: { group: K; key: string; value: HouseholdValues[K] | null; expected?: number } }[HouseholdGroup]
export type HouseholdSnapshot = { revision: number; week?: string; records: HouseholdRecords }

export function emptyHousehold(): HouseholdRecords {
  return { board: {}, meals: {}, chores: {}, profiles: {}, rides: {}, staples: {}, maintenance: {}, todoLists: {}, todoItems: {}, todoOrders: {},
    templates: {}, favorites: {}, choreChecks: {}, rewards: {}, rewardClaims: {}, activityIdeas: {}, activityVotes: {} }
}

export const todoKey = (list: string, item: string) => list + ':' + item

export function orderedTodos(items: Todo[], order?: string[] | null) {
  if (!order?.length) return items
  const remaining = new Map(items.map(item => [item.id, item]))
  const ordered = order.flatMap(id => {
    const item = remaining.get(id)
    remaining.delete(id)
    return item ? [item] : []
  })
  return [...ordered, ...remaining.values()]
}
export const familyWeek = (today: Date) => dateKey(weekStart(today, 0))
export const weekThrough = (week: string) => dateKey(shift(new Date(week + 'T12:00:00'), 6))
export const personWeekKey = (person: string, week: string) => person + ':' + week
export const rewardChoices = (reward: ChoreReward) => [reward.title, ...(reward.choices ?? [])]
export function rewardCheckCount(checks: (ChoreCheck & { date: string })[], person: string, week: string) {
  const through = weekThrough(week)
  return checks.filter(check => check.person === person && check.date >= week && check.date <= through).length
}

export function choreCheckChanges(chore: Chore, day: string, complete: boolean): HouseholdChange[] {
  const value = { ...chore, done: chore.repeat ? chore.done : complete, completedOn: complete ? day : undefined }
  const changes: HouseholdChange[] = [{ group: 'chores', key: chore.id, value }]
  const date = complete || chore.repeat ? day : chore.completedOn
  if (date) changes.push({ group: 'choreChecks', key: chore.id + ':' + date, value: complete ? { person: chore.person } : null })
  return changes
}

export function timeString(value: unknown): value is string {
  return typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
}

export function todoId(value: unknown): value is string {
  return typeof value === 'string' && /^[\w-]{1,80}$/.test(value) && !['__proto__', 'prototype', 'constructor'].includes(value)
}

export function dateString(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  return dateKey(new Date(value + 'T12:00:00')) === value
}

export function rideKey(event: Entry) {
  // A recurring occurrence gets its own ride plan. The same event can appear on several days.
  return encodeURIComponent(event.googleEventId ?? (event.source === 'google' ? event.id.slice(0, -11) : event.id)).replace(/[!'()*]/g, character => '%' + character.charCodeAt(0).toString(16))
}

export function mealLabel(meal?: PlannedMeal) {
  return typeof meal === 'string' ? meal : meal?.name ?? ''
}
