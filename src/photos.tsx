import { useEffect, useMemo, useState } from 'react'
import type { BoardPhoto, PhotoLibrary } from './photo-data'
import { useHorizontalSwipe } from './touch'
import { LoadingStatus } from './loading-status'
import { rememberMontagePhoto, selectMontagePhotos, usePhotoOrder } from './photo-order'

function Photo({ photo, lazy = false, onSettled, onReady }: {
  photo: BoardPhoto; lazy?: boolean; onSettled?: () => void; onReady?: () => void
}) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [attempt, setAttempt] = useState(0)
  function settle(next: 'ready' | 'failed') {
    setState(next)
    if (next === 'ready') onReady?.()
    onSettled?.()
  }
  return <div className="board-photo photo-content" data-photo-state={state}>
    {state !== 'failed' && <img key={attempt} src={photo.url} alt={photo.name} decoding="async" loading={lazy ? 'lazy' : undefined}
      draggable={false} onLoad={() => settle('ready')} onError={() => settle('failed')} />}
    {state === 'loading' && <div className="photo-overlay">{lazy ? null : <LoadingStatus label="Loading photo…" />}</div>}
    {state === 'failed' && <div className="photo-overlay photo-unavailable">
      <span role={lazy ? undefined : 'status'}>Photo unavailable</span>
      {!lazy && <button type="button" className="quiet" onClick={() => {
        setAttempt(value => value + 1)
        setState('loading')
      }}>Retry photo</button>}
    </div>}
  </div>
}

function PhotoStatus({ library }: { library: PhotoLibrary }) {
  const { collection, failed } = library
  const message = failed || collection?.status === 'unavailable' ? 'The photo folder is unavailable.'
    : collection?.status === 'connect' ? 'Connect Google Drive photos in Settings.'
    : collection?.status === 'empty' ? 'Add photos to your photo folder to get started.' : ''
  return message ? <p className="widget-meta" role="status">{message}</p>
    : !collection ? <LoadingStatus label="Loading photo library…" /> : null
}

const montageHistoryKey = 'family-board.montage-history.v1'
let montageHistory: string[] = []

function readMontageHistory() {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(montageHistoryKey) ?? 'null')
    if (Array.isArray(stored)) return stored.filter((id): id is string => typeof id === 'string').slice(-30)
  } catch { /* Keep the history in memory when browser storage is unavailable. */ }
  return montageHistory
}

function photoDisplayed(id: string) {
  montageHistory = rememberMontagePhoto(readMontageHistory(), id)
  try { localStorage.setItem(montageHistoryKey, JSON.stringify(montageHistory)) } catch { /* The in-memory history still works. */ }
}

export function PhotoMontage({ library, openPhoto }: { library: PhotoLibrary; openPhoto: (id: string) => void }) {
  const photos = library.collection?.photos
  const preview = useMemo(() => photos ? selectMontagePhotos(photos, readMontageHistory()) : [], [photos])
  if (!photos?.length) return <PhotoStatus library={library} />
  return <>
    <div className="montage">{preview.map(photo => <button key={photo.id} type="button" aria-label={'Open photo ' + photo.name}
      onClick={() => openPhoto(photo.id)}><Photo key={photo.url} photo={photo} lazy onReady={() => photoDisplayed(photo.id)} /></button>)}</div>
    {photos.length > preview.length && <p className="widget-meta">Showing {preview.length} of {photos.length} photos</p>}
  </>
}

export function PhotosPage({ library, initialPhotoId, openFrame, openSettings }: {
  library: PhotoLibrary; initialPhotoId?: string; openFrame: () => void; openSettings: () => void
}) {
  const { collection } = library
  const [photos, reshuffle] = usePhotoOrder(collection?.photos)
  const count = photos.length
  const [selected, setSelected] = useState(initialPhotoId)
  const [slideshow, setSlideshow] = useState<'stopped' | 'playing' | 'paused'>('stopped')
  const [settledId, setSettledId] = useState<string>()
  const current = Math.max(0, photos.findIndex(photo => photo.id === selected))
  const photo = photos[current]

  function movePhoto(direction: -1 | 1) {
    if (count < 2) return
    setSlideshow('stopped')
    setSettledId(undefined)
    setSelected(photos[(current + direction + count) % count].id)
  }
  const swipe = useHorizontalSwipe(movePhoto)

  function toggleSlideshow() {
    if (slideshow === 'playing') {
      setSlideshow('paused')
      return
    }
    if (slideshow === 'stopped' && photo) {
      setSettledId(undefined)
      setSelected(reshuffle(photo.id)[0]?.id)
    }
    setSlideshow('playing')
  }

  useEffect(() => {
    if (slideshow !== 'playing' || photos.length < 2 || !photo || settledId !== photo.id) return
    const timer = window.setTimeout(() => {
      setSettledId(undefined)
      const next = photos[current + 1] ?? reshuffle(photo.id)[0]
      setSelected(next?.id)
    }, 5_000)
    return () => window.clearTimeout(timer)
  }, [slideshow, photos, current, settledId, photo, reshuffle])

  return <section className="app-panel photo-page">
    <div className="widget-heading">
      <h1>Photos</h1>
      {count > 0 && <div className="photo-actions">
        <button className="primary" type="button" onClick={() => { setSlideshow('stopped'); openFrame() }}>Start photo frame</button>
        {count > 1 && <button className="quiet" type="button" onClick={toggleSlideshow}>
          {slideshow === 'playing' ? 'Pause slideshow' : slideshow === 'paused' ? 'Resume slideshow' : 'Play slideshow'}
        </button>}
      </div>}
    </div>
    <PhotoStatus library={library} />
    {!count && (library.failed || collection?.status === 'unavailable') &&
      <button type="button" className="quiet photo-retry" onClick={library.retry}>Retry photo library</button>}
    {photo ? <>
      <div className="photo-stage" {...swipe}>
        <button className="quiet icon" aria-label="Previous photo" disabled={count < 2} onClick={() => movePhoto(-1)}>‹</button>
        <Photo key={photo.id} photo={photo} onSettled={() => setSettledId(photo.id)} />
        <button className="quiet icon" aria-label="Next photo" disabled={count < 2} onClick={() => movePhoto(1)}>›</button>
      </div>
      <p className="photo-position"><span>{photo.name}</span><span className="widget-meta">{current + 1} of {count}</span></p>
    </> : collection?.source === 'drive' ? <div className="photo-setup">
      <p>{collection.status === 'empty' ? 'Add pictures to the connected Google Drive folder.'
        : collection.status === 'connect' ? 'Connect the Google account that can open your photo folder.'
          : 'Check the Drive folder access and connection in Settings.'}</p>
      {collection.status !== 'empty' && <button className="primary" type="button" onClick={openSettings}>Open photo settings</button>}
    </div> : collection && <div className="photo-setup">
      {collection.source === 'local'
        ? <p>On the PC, put pictures in <code>photos.local</code> in the Family Board project folder.</p>
        : <p>On the PC, check the folder path and make sure your photos are available offline.</p>}
      <p>To use Google Drive, sync a dedicated photo folder to the PC and set its path in <code>FAMILY_BOARD_PHOTOS_DIR</code>.</p>
    </div>}
  </section>
}
