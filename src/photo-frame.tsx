import { useEffect, useMemo, useRef, useState } from 'react'
import type { BoardPhoto } from './photo-data'
import { LoadingStatus } from './loading-status'
import { usePhotoOrder } from './photo-order'

const photoDuration = 8000
const loadTimeout = 40_000

type ShownPhoto = { photo: BoardPhoto; order: readonly BoardPhoto[]; since: number }

function FrameImage({ photo, visible, onReady, onFailure }: {
  photo: BoardPhoto; visible: boolean; onReady: () => void; onFailure: () => void
}) {
  const image = useRef<HTMLImageElement>(null)
  return <img ref={image} src={photo.url} alt={photo.name} aria-hidden={!visible}
    className={visible ? undefined : 'photo-frame-preload'} draggable={false} decoding="async"
    onLoad={event => {
      const element = event.currentTarget
      void element.decode().then(() => {
        if (image.current === element) onReady()
      }, () => {
        if (image.current === element) onFailure()
      })
    }}
    onError={onFailure} />
}

export function PhotoFrame({ photos, quiet, onExit }: { photos: BoardPhoto[]; quiet: boolean; onExit: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [failed, setFailed] = useState<string[]>([])
  const [shown, setShown] = useState<ShownPhoto>()
  const [readyId, setReadyId] = useState<string>()
  const [waitingSince, setWaitingSince] = useState<number>()
  const candidates = useMemo(() => photos.filter(photo => !failed.includes(photo.id)), [photos, failed])
  const [order, reshuffle] = usePhotoOrder(candidates)
  const current = shown && candidates.some(photo => photo.id === shown.photo.id) ? shown : undefined
  // A reshuffle starts the next pass at the beginning of the new order.
  const index = current && current.order === order ? order.findIndex(photo => photo.id === current.photo.id) : -1
  const pending = order.find((photo, nextIndex) => nextIndex > index && photo.id !== current?.photo.id)
  const pendingId = pending?.id
  const ready = pendingId !== undefined && pendingId === readyId
  const loading = Boolean(pending && (!current || waitingSince === current.since))

  useEffect(() => {
    const frame = dialog.current
    frame?.showModal()
    return () => frame?.close()
  }, [])

  useEffect(() => {
    if (!pendingId || ready) return
    const timer = window.setTimeout(() => setFailed(previous => [...previous, pendingId]), loadTimeout)
    return () => window.clearTimeout(timer)
  }, [pendingId, ready])

  useEffect(() => {
    if (!pending || (!current && !ready)) return
    const due = current ? current.since + photoDuration * (ready ? 1 : 2) : performance.now()
    const timer = window.setTimeout(() => {
      if (!ready) {
        setWaitingSince(current?.since)
        return
      }
      if (order.length > 1 && pending === order[order.length - 1]) reshuffle(pending.id)
      setShown({ photo: pending, order, since: performance.now() })
      setReadyId(undefined)
      setWaitingSince(undefined)
    }, Math.max(0, due - performance.now()))
    return () => window.clearTimeout(timer)
  }, [current, order, pending, ready, reshuffle])

  return <dialog ref={dialog} className={'photo-frame' + (quiet ? ' photo-frame-quiet' : '')} aria-label="Photo frame"
    onCancel={event => { event.preventDefault(); onExit() }}>
    {/* Keep the decoded image mounted when it moves from pending to visible. */}
    {[current?.photo, pending].map(photo => photo && <FrameImage key={photo.id} photo={photo}
      visible={photo.id === current?.photo.id && !loading}
      onReady={() => setReadyId(photo.id)}
      onFailure={() => setFailed(previous => [...previous, photo.id])} />)}
    {!current && !pending && <p>Photos are unavailable.</p>}
    {loading && <div className="photo-frame-loading"><LoadingStatus label="Loading photo…" /></div>}
    <button className="photo-frame-exit" type="button" onClick={onExit} autoFocus>
      <span>Back to board</span>
    </button>
  </dialog>
}
