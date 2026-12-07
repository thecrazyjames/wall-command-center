import type { DatabaseSync } from 'node:sqlite'
import { boardApi, atomic } from './board-api.js'
import { readEventBody } from './google-calendar-events.js'
import { dateString, defaultProfiles, emptyHousehold, familyWeek, isChildProfile, mealSlots, profileColors, rewardChoices, timeString, todoId, weekThrough } from './src/household-types.js'
import type { ActivityIdea, ChecklistTemplate, ChoreReward, HouseholdChange, HouseholdGroup, HouseholdSnapshot, Profile, Recipe, Ride, Todo } from './src/household-types.js'
import { boardNameLimit } from './src/household-types.js'
import type { Chore } from './src/family.js'
import { catalogItems, groceryNameKey, isGroceryCategory } from './src/grocery-catalog.js'
import type { CatalogItem } from './src/grocery-catalog.js'
import { maxGroceryText } from './src/grocery-types.js'
import { validAppearance } from './src/appearance.js'

const groups = Object.keys(emptyHousehold())
const importGroups: ReadonlySet<HouseholdGroup> = new Set(['meals', 'chores', 'todoLists', 'todoItems'])
const text = (value: unknown, limit: number) => typeof value === 'string' && Boolean(value.trim()) && value.length <= limit
const id = (value: unknown) => typeof value === 'string' && /^[\w.:@%+-]{1,1024}$/.test(value) && !['__proto__','prototype','constructor'].includes(value)
const integer = (value: unknown, low: number, high: number) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= low && value <= high
const optionalId = (value: unknown) => value === undefined || todoId(value)
const familyMember = (value: unknown): value is string => todoId(value) && value !== 'Everyone'

function validReward(reward: ChoreReward | undefined) {
  if (!reward || !integer(reward.goal, 1, 100) || !text(reward.title, 100) || !validAppearance(reward.appearance)) return false
  if (reward.choices === undefined) return true
  if (!Array.isArray(reward.choices) || reward.choices.length > 2 || !reward.choices.every(choice => text(choice, 100))) return false
  const choices = rewardChoices(reward)
  return new Set(choices.map(choice => choice.trim().toLowerCase())).size === choices.length
}
function duplicateCatalogItem(db: DatabaseSync, changes: HouseholdChange[]) {
  const edits = changes.filter(edit => edit.group === 'staples')
  if (!edits.some(edit => edit.value !== null)) return
  const rows = db.prepare("SELECT name, value FROM household_records WHERE group_name = 'staples'").all()
  const saved = new Map<string, CatalogItem | null>(
    rows.map(row => [String(row.name), row.value === null ? null : JSON.parse(String(row.value))]),
  )
  const previousNames = new Map(catalogItems(saved).map(item => [item.id, groceryNameKey(item.text)]))
  const changedNames = new Map<string, string>()
  for (const edit of edits) {
    saved.set(edit.key, edit.value)
    if (edit.value) {
      const name = groceryNameKey(edit.value.text)
      if (previousNames.get(edit.key) !== name) changedNames.set(name, edit.value.text.trim())
    }
  }
  // Older entries may already share a name. Validate new names without blocking edits that keep or resolve those duplicates.
  if (!changedNames.size) return
  const names = new Set<string>()
  for (const item of catalogItems(saved)) {
    const key = groceryNameKey(item.text)
    const changed = changedNames.get(key)
    if (changed === undefined) continue
    if (names.has(key)) return changed
    names.add(key)
  }
}

function validRecipe(value: unknown): value is Recipe {
  if (!value || typeof value !== 'object') return false
  const recipe = value as Recipe
  return text(recipe.id, 60) && text(recipe.name, 160) && text(recipe.category, 100) &&
    Array.isArray(recipe.ingredients) && recipe.ingredients.length <= 9 && recipe.ingredients.every(ingredient => text(ingredient, 600)) &&
    (recipe.instructions === undefined || typeof recipe.instructions === 'string' && recipe.instructions.length <= 40_000) &&
    (recipe.imageUrl == null || text(recipe.imageUrl, 2000))
}

function accepted(raw: unknown): raw is HouseholdChange {
  if (!raw || typeof raw !== 'object') return false
  const edit = raw as HouseholdChange
  if (!id(edit.key) || !groups.includes(edit.group) || (edit.expected !== undefined && !integer(edit.expected, 0, Number.MAX_SAFE_INTEGER))) return false
  const value = edit.value
  if (edit.group === 'board') return edit.key === 'name' && typeof value === 'string' &&
    text(value, boardNameLimit) && value === value.trim() && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value)
  if (edit.group === 'meals') {
    const [date, slot, extra] = edit.key.split(':')
    if (extra !== undefined || !dateString(date) || !mealSlots.some(name => name === slot)) return false
    return value === null || text(value, 160) || validRecipe(value)
  }
  if (edit.group === 'todoLists') return todoId(edit.key) &&
    (edit.value === null || edit.value?.id === edit.key && text(edit.value.name, 60))
  if (edit.group === 'todoOrders') return todoId(edit.key) && (edit.value === null ||
    Array.isArray(edit.value) && edit.value.every(todoId) && new Set(edit.value).size === edit.value.length)
  if (edit.group === 'todoItems') {
    const [list, task, extra] = edit.key.split(':')
    return extra === undefined && todoId(list) && todoId(task) &&
      (edit.value === null || edit.value?.id === task && text(edit.value.text, 160) && typeof edit.value.done === 'boolean' &&
        validAppearance(edit.value.appearance) &&
        optionalId(edit.value.assignee) && (edit.value.due === undefined || dateString(edit.value.due)) &&
        (edit.value.dueTime === undefined || dateString(edit.value.due) && timeString(edit.value.dueTime)))
  }
  if (edit.group === 'choreChecks') return id(edit.key.slice(0, -11)) && edit.key.at(-11) === ':' && dateString(edit.key.slice(-10)) &&
    (edit.value === null || id(edit.value?.person))
  if (edit.group === 'rewards') return familyMember(edit.key) && (edit.value === null || validReward(edit.value))
  if (edit.group === 'activityIdeas') return todoId(edit.key) && (edit.value === null || edit.value?.id === edit.key &&
    familyMember(edit.value.person) && dateString(edit.value.week) && text(edit.value.title, 100) && validAppearance(edit.value.appearance))
  if (edit.group === 'activityVotes' || edit.group === 'rewardClaims') {
    const [person, week, extra] = edit.key.split(':')
    if (extra !== undefined || !familyMember(person) || !dateString(week)) return false
    return edit.group === 'activityVotes' ? edit.value === null || todoId(edit.value?.idea)
      : edit.value === null || text(edit.value?.title, 100)
  }
  if (edit.group === 'favorites') return todoId(edit.key) && (edit.value === null || validRecipe(edit.value) && edit.value.id === edit.key)
  if (edit.group === 'templates') return todoId(edit.key) && (edit.value === null ||
    edit.value?.id === edit.key && text(edit.value.name, 60) && Array.isArray(edit.value.tasks) && edit.value.tasks.length > 0 &&
    edit.value.tasks.length <= 100 && edit.value.tasks.every(task => text(task?.text, 160) && optionalId(task?.assignee) && validAppearance(task.appearance)))
  if (value === null) return edit.group !== 'profiles' || !defaultProfiles.some(profile => profile.id === edit.key)
  if (!value || typeof value !== 'object') return false
  switch (edit.group) {
    case 'chores': {
      const chore = edit.value!
      return chore.id === edit.key && text(chore.title, 120) && id(chore.person) && typeof chore.done === 'boolean' &&
        (chore.repeat === undefined || chore.repeat === 'daily' || chore.repeat === 'weekly' && integer(chore.weekday, 0, 6)) &&
        (chore.routine === undefined || chore.repeat === 'daily' && (chore.routine === 'Morning' || chore.routine === 'Bedtime')) &&
        (chore.completedOn === undefined || dateString(chore.completedOn))
    }
    case 'profiles':
      return edit.key !== 'Everyone' && edit.value!.id === edit.key && text(edit.value!.name, 36) && profileColors.includes(edit.value!.color) &&
        (edit.value!.child === undefined || typeof edit.value!.child === 'boolean')
    case 'rides': {
      const ride = edit.value!
      return (ride.dropoff === '' || id(ride.dropoff)) && (ride.pickup === '' || id(ride.pickup)) && integer(ride.reminder, 0, 120)
    }
    case 'staples':
      return edit.value!.id === edit.key && text(edit.value!.text, maxGroceryText) &&
        (edit.value!.category === undefined || isGroceryCategory(edit.value!.category))
    case 'maintenance': {
      const task = edit.value!
      return task.id === edit.key && text(task.title, 120) && dateString(task.due) && integer(task.days, 1, 3650) &&
        (task.completedOn === undefined || dateString(task.completedOn))
    }
  }
  return false
}

function read(db: DatabaseSync): HouseholdSnapshot {
  const revision = Number(db.prepare('SELECT revision FROM household_revision WHERE id = 1').get()?.revision)
  const records = emptyHousehold()
  for (const row of db.prepare('SELECT group_name, name, value, version FROM household_records ORDER BY rowid').all()) {
    const group = String(row.group_name) as HouseholdGroup
    if (!groups.includes(group) || !id(row.name)) continue
    const groupRecords = records[group] as Record<string, { value: unknown; version: number }>
    groupRecords[String(row.name)] = { value: row.value === null ? null : JSON.parse(String(row.value)), version: Number(row.version) }
  }
  return { revision, week: familyWeek(new Date()), records }
}

function kidsChangeProblem(db: DatabaseSync, changes: HouseholdChange[]) {
  const actions = changes.filter(edit => edit.group === 'activityIdeas' || edit.group === 'activityVotes' || edit.group === 'rewardClaims')
  if (!actions.length) return
  if (changes.length !== 1) return 'Save one activity, vote, or reward claim at a time.'
  const edit = actions[0]
  const record = db.prepare('SELECT value FROM household_records WHERE group_name = ? AND name = ?')
  const currentWeek = familyWeek(new Date())
  const saved = record.get(edit.group, edit.key)?.value
  if (edit.group === 'activityIdeas') {
    if (!edit.value) return
    if (saved) {
      const previous = JSON.parse(String(saved)) as ActivityIdea
      if (previous.person !== edit.value.person || previous.week !== edit.value.week) return 'The author and week of an idea cannot change.'
      return
    }
    if (edit.expected !== 0) return 'This idea was removed. Add a new idea instead.'
  }
  const [person, week] = edit.group === 'activityIdeas' && edit.value
    ? [edit.value.person, edit.value.week] : edit.key.split(':')
  if (edit.group === 'rewardClaims' && (!edit.value || saved && week < currentWeek)) return
  if (week !== currentWeek) return 'A new week has started. Try again with this week’s board.'
  const savedProfile = record.get('profiles', person)?.value
  const profile = savedProfile ? JSON.parse(String(savedProfile)) as Profile : defaultProfiles.find(item => item.id === person)
  if (edit.group === 'rewardClaims' && saved && (!profile || !isChildProfile(profile))) return
  if (!profile) return 'Choose an existing family member.'
  if (edit.group === 'activityVotes' && edit.value) {
    const idea = record.get('activityIdeas', edit.value.idea)?.value
    if (!idea || (JSON.parse(String(idea)) as ActivityIdea).week !== week) return 'Choose an activity suggested for this week.'
  }
  if (edit.group !== 'rewardClaims' || !edit.value) return
  if (!isChildProfile(profile)) return 'Choose a profile shown on Kids’ Today.'
  const savedReward = record.get('rewards', person)?.value
  const reward = savedReward ? JSON.parse(String(savedReward)) as ChoreReward : undefined
  if (saved && !reward) return
  if (!reward || !rewardChoices(reward).includes(edit.value.title)) return 'That choice is no longer available. Check this week’s reward.'
  if (saved) return
  const checks = db.prepare(`SELECT COUNT(*) AS total FROM household_records
    WHERE group_name = 'choreChecks' AND value IS NOT NULL AND substr(name, -10) BETWEEN ? AND ?
    AND json_extract(value, '$.person') = ?`).get(week, weekThrough(week), person)
  if (Number(checks?.total) < reward.goal) return 'Finish your weekly checkoffs before claiming a reward.'
}

function detachProfile(db: DatabaseSync, person: string, revision: number) {
  const update = db.prepare('UPDATE household_records SET value = ?, version = ? WHERE group_name = ? AND name = ?')
  const rows = db.prepare(`SELECT group_name, name, value FROM household_records
    WHERE value IS NOT NULL AND group_name IN ('chores', 'todoItems', 'templates', 'rides', 'rewards')`).all()
  for (const row of rows) {
    const value = JSON.parse(String(row.value))
    let next: Chore | Todo | ChecklistTemplate | Ride | null | undefined
    switch (row.group_name) {
      case 'chores':
        if (value.person === person) next = { ...value, person: 'Everyone' }
        break
      case 'todoItems':
        if (value.assignee === person) next = { ...value, assignee: undefined }
        break
      case 'templates':
        if ((value as ChecklistTemplate).tasks.some(task => task.assignee === person)) {
          next = { ...value, tasks: (value as ChecklistTemplate).tasks.map(task => task.assignee === person ? { ...task, assignee: undefined } : task) }
        }
        break
      case 'rides': {
        const { dropoff, pickup } = value as Ride
        if (dropoff !== person && pickup !== person) break
        const ride = { ...value, dropoff: dropoff === person ? '' : dropoff, pickup: pickup === person ? '' : pickup } as Ride
        next = ride.dropoff || ride.pickup ? ride : null
        break
      }
      case 'rewards':
        if (row.name === person) next = null
        break
    }
    if (next !== undefined) update.run(next === null ? null : JSON.stringify(next), revision, row.group_name, row.name)
  }
  db.prepare(`UPDATE household_records SET value = NULL, version = ? WHERE group_name = 'activityVotes'
    AND value IS NOT NULL AND substr(name, 1, ?) = ?`).run(revision, person.length + 1, person + ':')
}

export function householdStore(project: string, allowedHosts: string[]) {
  return boardApi(project, allowedHosts, 'household', `
    CREATE TABLE IF NOT EXISTS household_revision (id INTEGER PRIMARY KEY CHECK (id = 1), revision INTEGER NOT NULL);
    INSERT OR IGNORE INTO household_revision VALUES (1, 0);
    CREATE TABLE IF NOT EXISTS household_records (
      group_name TEXT NOT NULL, name TEXT NOT NULL, value TEXT, version INTEGER NOT NULL, UNIQUE (group_name, name)
    );
  `, async ({ req, path, db }) => {
    if (!path && req.method === 'GET') return { data: atomic(db, 'read', () => read(db)) }
    const importing = path === '/import'
    if ((path && !importing) || req.method !== 'POST') return { status: 405, data: { error: 'Action unavailable.' } }
    const body = await readEventBody(req, 1024 * 1024) as { changes?: unknown }
    const changes = body?.changes
    if (!Array.isArray(changes) || !changes.length || changes.length > 200 || !changes.every(accepted) ||
      new Set(changes.map(change => change.group + '/' + change.key)).size !== changes.length ||
      (importing && changes.some(change => !importGroups.has(change.group) || change.value === null))) {
      return { status: 400, data: { error: 'Review the household entries and try again.' } }
    }
    return atomic(db, 'write', () => {
      const select = db.prepare('SELECT version, value FROM household_records WHERE group_name = ? AND name = ?')
      const listChanges = new Map(changes.filter(edit => edit.group === 'todoLists').map(edit => [edit.key, edit]))
      function listExists(itemKey: string) {
        const list = itemKey.split(':', 1)[0]
        const saved = select.get('todoLists', list)
        const pending = listChanges.get(list)
        // Imports can fill vacancies, but must never revive a deleted list.
        return pending && (!importing || !saved) ? pending.value !== null : saved?.value != null
      }
      if (!importing && changes.some(edit => edit.expected === undefined ||
        Number(select.get(edit.group, edit.key)?.version ?? 0) !== edit.expected)) {
        return { status: 409, data: { error: 'Another device changed this item. Review the latest version and try again.', snapshot: read(db) } }
      }
      const duplicate = duplicateCatalogItem(db, changes)
      if (duplicate) return { status: 409, data: { error: duplicate + ' is already in the grocery catalog.', snapshot: read(db) } }
      const kidsProblem = kidsChangeProblem(db, changes)
      if (kidsProblem) return { status: 409, data: { error: kidsProblem, snapshot: read(db) } }
      if (!importing && changes.some(edit => (edit.group === 'todoItems' || edit.group === 'todoOrders') &&
        edit.value !== null && !listExists(edit.key))) {
        return { status: 409, data: { error: 'This list is no longer available.', snapshot: read(db) } }
      }
      const revision = Number(db.prepare('SELECT revision FROM household_revision WHERE id = 1').get()?.revision) + 1
      const assign = db.prepare(`INSERT INTO household_records (group_name,name,value,version) VALUES (?,?,?,?)
        ON CONFLICT(group_name,name) DO UPDATE SET value=excluded.value, version=excluded.version`)
      const deleteTasks = db.prepare(`UPDATE household_records SET value = NULL, version = ?
        WHERE group_name = 'todoItems' AND substr(name, 1, ?) = ? AND value IS NOT NULL`)
      let changed = false
      for (const edit of changes) {
        if (importing && (select.get(edit.group, edit.key) || edit.group === 'todoItems' && !listExists(edit.key))) continue
        assign.run(edit.group, edit.key, edit.value === null ? null : JSON.stringify(edit.value), revision)
        if (edit.group === 'todoLists' && edit.value === null) {
          deleteTasks.run(revision, edit.key.length + 1, edit.key + ':')
          if (select.get('todoOrders', edit.key)?.value != null) assign.run('todoOrders', edit.key, null, revision)
        }
        if (edit.group === 'activityIdeas' && edit.value === null) {
          db.prepare(`UPDATE household_records SET value = NULL, version = ? WHERE group_name = 'activityVotes'
            AND value IS NOT NULL AND json_extract(value, '$.idea') = ?`).run(revision, edit.key)
        }
        changed = true
      }
      for (const edit of changes) {
        if (edit.group === 'profiles' && edit.value === null) detachProfile(db, edit.key, revision)
      }
      if (changed) db.prepare('UPDATE household_revision SET revision = ? WHERE id = 1').run(revision)
      return { data: read(db) }
    })
  })
}
