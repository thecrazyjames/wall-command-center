import { useEffect, useState } from 'react'

export type BoardPhoto = { id: string; name: string; url: string }
export type PhotoCollection = {
  status: 'ready' | 'empty' | 'unavailable'
  source: 'local' | 'configured'
  photos: BoardPhoto[]
}

export function usePhotoCollection() {
  const [collection, setCollection] = useState<PhotoCollection>()
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    async function refresh() {
      try {
        const response = await fetch('/api/photos', { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]) })
        if (!response.ok) throw new Error('Photo collection unavailable')
        const next = await response.json() as PhotoCollection
        if (!controller.signal.aborted) {
          setCollection(next)
          setFailed(false)
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      }
    }
    void refresh()
    const timer = setInterval(refresh, 30_000)
    return () => { controller.abort(); clearInterval(timer) }
  }, [])

  return { collection, failed }
}

export type PhotoLibrary = ReturnType<typeof usePhotoCollection>
