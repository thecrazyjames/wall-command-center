import { useEffect, useState } from 'react'
import type { GrocerySnapshot } from './grocery-types'

async function groceryRequest(path: string, init?: RequestInit): Promise<GrocerySnapshot> {
  const response = await fetch(path, { signal: AbortSignal.timeout(8_000), ...init })
  const data = await response.json().catch(() => null)
  if (!response.ok || typeof data?.revision !== 'number' || !Array.isArray(data.items)) {
    throw new Error(data?.error || 'The shared list is unavailable. Try again.')
  }
  return data
}

function useBoardList(route: '/api/groceries' | '/api/notes', active: boolean) {
  const [list, setList] = useState<GrocerySnapshot>()
  const [offline, setOffline] = useState(false)

  function apply(snapshot: GrocerySnapshot) {
    setList(current => !current || snapshot.revision > current.revision ? snapshot : current)
    setOffline(false)
  }

  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    let reading = false
    async function refresh() {
      if (reading || document.visibilityState === 'hidden') return
      reading = true
      try {
        const snapshot = await groceryRequest(route, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]) })
        if (!controller.signal.aborted) apply(snapshot)
      } catch {
        if (!controller.signal.aborted) setOffline(true)
      } finally {
        reading = false
      }
    }
    void refresh()
    const timer = window.setInterval(refresh, 4000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [active, route])

  async function change(method: 'POST' | 'PATCH' | 'DELETE', path = '', body?: object) {
    apply(await groceryRequest(route + path, {
      method, ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    }))
  }

  return { list, offline, change }
}

export function useGroceries(active: boolean) {
  return useBoardList('/api/groceries', active)
}

export function useNotes(active: boolean) {
  return useBoardList('/api/notes', active)
}
