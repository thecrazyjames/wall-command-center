import { useEffect, useState } from 'react'

export type BoardPhoto = { id: string; name: string; url: string }
export type PhotoCollection = {
  status: 'ready' | 'empty' | 'unavailable' | 'connect'
  source: 'local' | 'configured' | 'drive'
  photos: BoardPhoto[]
}

export function usePhotoCollection() {
  const [collection, setCollection] = useState<PhotoCollection>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    async function refresh() {
      try {
        const response = await fetch('/api/photos', { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]) })
        if (!response.ok) throw new Error('Photo collection unavailable')
        const next = await response.json() as PhotoCollection
        if (!controller.signal.aborted) {
          setCollection(previous => previous?.status === next.status && previous.source === next.source &&
            previous.photos.length === next.photos.length && previous.photos.every((photo, index) => {
              const current = next.photos[index]
              return photo.id === current.id && photo.name === current.name && photo.url === current.url
            }) ? previous : next)
          setFailed(false)
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      }
    }
    void refresh()
    const timer = setInterval(refresh, 30_000)
    return () => { controller.abort(); clearInterval(timer) }
  }, [attempt])

  return { collection, failed, retry() { setFailed(false); setAttempt(value => value + 1) } }
}

export type PhotoLibrary = ReturnType<typeof usePhotoCollection>
