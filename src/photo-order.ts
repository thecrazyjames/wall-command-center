import { useCallback, useMemo, useState } from 'react'
import type { BoardPhoto } from './photo-data'

const emptyAlbum: readonly BoardPhoto[] = []
const montageHistoryLimit = 30

export function rememberMontagePhoto(history: readonly string[], id: string) {
  return [...history.filter(previous => previous !== id), id].slice(-montageHistoryLimit)
}

export function selectMontagePhotos(photos: readonly BoardPhoto[], history: readonly string[]) {
  const candidates = new Map(shufflePhotos(photos).map(photo => [photo.id, photo]))
  const preview: BoardPhoto[] = []
  let recent = history
  while (preview.length < 3 && candidates.size) {
    const blocked = new Set(recent)
    const next = [...candidates.keys()].find(id => !blocked.has(id)) ??
      recent.find(id => candidates.has(id))
    if (next === undefined) break
    preview.push(candidates.get(next)!)
    candidates.delete(next)
    recent = rememberMontagePhoto(recent, next)
  }
  return preview
}

export function shufflePhotos(photos: readonly BoardPhoto[], avoidFirst?: string) {
  const order = [...photos]
  for (let index = order.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1))
    const photo = order[index]
    order[index] = order[other]
    order[other] = photo
  }
  if (order.length > 1 && order[0].id === avoidFirst) {
    const other = 1 + Math.floor(Math.random() * (order.length - 1))
    const photo = order[0]
    order[0] = order[other]
    order[other] = photo
  }
  return order
}

export function usePhotoOrder(photos: readonly BoardPhoto[] = emptyAlbum) {
  const initialOrder = useMemo(() => shufflePhotos(photos), [photos])
  const [round, setRound] = useState<{ album: readonly BoardPhoto[]; order: BoardPhoto[] }>()
  const reshuffle = useCallback((previousId: string) => {
    const order = shufflePhotos(photos, previousId)
    setRound({ album: photos, order })
    return order
  }, [photos])
  return [round?.album === photos ? round.order : initialOrder, reshuffle] as const
}
