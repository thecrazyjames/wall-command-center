import { useRef, useState } from 'react'
import type { Household } from './household-data'
import { todoKey } from './household-types'
import type { HouseholdChange, HouseholdSnapshot, ListTitle, Todo } from './household-types'

type TodoChange = Extract<HouseholdChange, { group: 'todoLists' | 'todoItems' | 'todoOrders' }>

export function useTodoActions(household: Household) {
  const [error, setError] = useState('')
  const [pending, setPending] = useState<Set<string>>(() => new Set())
  const inFlight = useRef(new Set<string>())
  const busy = (list: string, task?: string) => pending.has(list) || Boolean(task && pending.has(todoKey(list, task)))

  async function commit(edit: TodoChange) {
    const key = edit.key
    const listId = key.split(':', 1)[0]
    const running = inFlight.current
    if (!household.ready || running.has(listId) || running.has(key)) return false
    running.add(key)
    setPending(new Set(running))
    setError('')
    try {
      await household.change([edit])
      return true
    } catch (problem) {
      // A response lost after a successful create can be retried with the same ID.
      const snapshot = (problem as { snapshot?: HouseholdSnapshot }).snapshot
      const saved = snapshot?.records[edit.group]?.[key]?.value as Record<string, unknown> | null | undefined
      if (edit.value === null && saved === null) return true
      if (edit.group === 'todoOrders' && Array.isArray(saved) && edit.value?.length === saved.length &&
        edit.value.every((id, index) => id === saved[index])) return true
      if (edit.group !== 'todoOrders' && edit.expected === 0 && edit.value && saved &&
        Object.entries(edit.value).every(([name, value]) => saved[name] === value)) return true
      setError(problem instanceof Error && problem.name === 'Error' ? problem.message : 'Could not save the shared list. Try again.')
      return false
    } finally {
      running.delete(key)
      setPending(new Set(running))
    }
  }

  const saveList = (value: ListTitle, expected: number) => commit({ group: 'todoLists', key: value.id, value, expected })
  const deleteList = (key: string, expected: number) => commit({ group: 'todoLists', key, value: null, expected })
  const saveTask = (list: string, value: Todo, expected?: number) =>
    commit({ group: 'todoItems', key: todoKey(list, value.id), value, expected })
  const deleteTask = (list: string, task: string) => commit({ group: 'todoItems', key: todoKey(list, task), value: null })
  const saveOrder = (list: string, value: string[], expected: number) => commit({ group: 'todoOrders', key: list, value, expected })
  function toggleTask(list: string, task: string) {
    const item = household.record('todoItems', todoKey(list, task))
    if (item) void saveTask(list, { ...item, done: !item.done })
  }

  return { ready: household.ready, loading: household.loading, updating: pending.size > 0,
    lists: household.lists, version: household.version, error, busy, saveList, deleteList, saveTask, deleteTask, toggleTask, saveOrder }
}

export type TodoActions = ReturnType<typeof useTodoActions>
