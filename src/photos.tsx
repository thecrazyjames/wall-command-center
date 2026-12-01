import { useEffect, useState } from 'react'
import type { BoardPhoto, PhotoLibrary } from './photo-data'
import { useHorizontalSwipe } from './touch'

function Photo({ photo, lazy = false }: { photo: BoardPhoto; lazy?: boolean }) {
  const [failed, setFailed] = useState(false)
  return failed
    ? <div className="board-photo photo-unavailable" role="img" aria-label={photo.name + ' unavailable'}>Photo unavailable</div>
    : <img className="board-photo" src={photo.url} alt={photo.name} decoding="async" loading={lazy ? 'lazy' : undefined}
      draggable={false} onError={() => setFailed(true)} />
}

function PhotoStatus({ library }: { library: PhotoLibrary }) {
  const { collection, failed } = library
  const message = failed || collection?.status === 'unavailable' ? 'The photo folder is unavailable.'
    : !collection ? 'Loading photos…' : collection.status === 'empty' ? 'Add photos to your photo folder to get started.' : ''
  return message ? <p className="widget-meta" role="status">{message}</p> : null
}

export function PhotoMontage({ library }: { library: PhotoLibrary }) {
  const photos = library.collection?.photos ?? []
  if (!photos.length) return <PhotoStatus library={library} />
  const preview = photos.slice(0, 3)
  return <>
    <div className="montage">{preview.map(photo => <Photo key={photo.id} photo={photo} lazy />)}</div>
    {photos.length > preview.length && <p className="widget-meta">Showing {preview.length} of {photos.length} photos</p>}
  </>
}

export function PhotosPage({ library }: { library: PhotoLibrary }) {
  const { collection } = library
  const photos = collection?.photos
  const count = photos?.length ?? 0
  const [selected, setSelected] = useState<string>()
  const [playing, setPlaying] = useState(false)
  const [browsing, setBrowsing] = useState(false)
  const current = Math.max(0, photos?.findIndex(photo => photo.id === selected) ?? -1)
  const photo = photos?.[current]

  function movePhoto(direction: -1 | 1) {
    if (!photos || count < 2) return
    setPlaying(false)
    setSelected(photos[(current + direction + count) % count].id)
  }
  const swipe = useHorizontalSwipe(movePhoto)

  useEffect(() => {
    if (!playing || !photos || photos.length < 2) return
    const timer = window.setTimeout(() => {
      setSelected(photos[(current + 1) % photos.length].id)
    }, 5_000)
    return () => window.clearTimeout(timer)
  }, [playing, photos, current])

  return <section className="app-panel photo-page">
    <div className="widget-heading">
      <h1>Photos</h1>
      {count > 1 && <div className="photo-actions">
        <button className="quiet" onClick={() => { setPlaying(false); setBrowsing(value => !value) }}>
          {browsing ? 'Back to photo' : `All photos (${count})`}
        </button>
        {!browsing && <button className="quiet" onClick={() => setPlaying(value => !value)}>{playing ? 'Pause slideshow' : 'Play slideshow'}</button>}
      </div>}
    </div>
    <PhotoStatus library={library} />
    {browsing && photos?.length ? <ul className="photo-grid" aria-label="All photos">
      {photos.map(item => <li key={item.id}>
        <button type="button" className="photo-tile" aria-label={item.name} aria-current={item.id === photo?.id ? 'true' : undefined}
          onClick={() => { setSelected(item.id); setBrowsing(false) }}>
          <Photo photo={item} lazy />
          <span className="widget-meta">{item.name}</span>
        </button>
      </li>)}
    </ul> : photo ? <>
      <div className="photo-stage" {...swipe}>
        <button className="quiet icon" aria-label="Previous photo" disabled={count < 2} onClick={() => movePhoto(-1)}>‹</button>
        <Photo key={photo.id} photo={photo} />
        <button className="quiet icon" aria-label="Next photo" disabled={count < 2} onClick={() => movePhoto(1)}>›</button>
      </div>
      <p className="photo-position"><span>{photo.name}</span><span className="widget-meta">{current + 1} of {count}</span></p>
    </> : collection && <div className="photo-setup">
      {collection.source === 'local'
        ? <p>On the PC, put pictures in <code>photos.local</code> in the Family Board project folder.</p>
        : <p>On the PC, check the folder path and make sure your photos are available offline.</p>}
      <p>To use Google Drive, sync a dedicated photo folder to the PC and set its path in <code>FAMILY_BOARD_PHOTOS_DIR</code>.</p>
    </div>}
  </section>
}
