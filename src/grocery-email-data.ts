import { useEffect, useState } from 'react'

type EmailStatus = { configured: boolean; connected: boolean; recipient: string | null; recipients: string[]; canConnectHere: boolean }

export function useGroceryEmailStatus() {
  const [status, setStatus] = useState<EmailStatus>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      if (document.hidden) return
      try {
        const response = await fetch('/api/grocery-email/status', {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]),
        })
        if (!response.ok) throw new Error('Grocery email is unavailable.')
        const data = await response.json() as EmailStatus
        if (!controller.signal.aborted) {
          setStatus(data)
          setFailed(false)
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      }
    }
    void load()
    document.addEventListener('visibilitychange', load)
    return () => {
      controller.abort()
      document.removeEventListener('visibilitychange', load)
    }
  }, [])
  return { status, failed }
}
