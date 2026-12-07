import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, readdir, realpath } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'
import { Worker } from 'node:worker_threads'
import type { Connect, Plugin } from 'vite'
import { drivePhotoIsCurrent, drivePhotoMedia, isDriveId, listDrivePhotos } from './google-drive-photos.js'
import type { DrivePhotoAccess } from './google-drive-photos.js'
import type { PhotoCollection } from './src/photo-data.js'

const mimeTypes = new Map([
  ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.png', 'image/png'], ['.webp', 'image/webp'],
  ['.avif', 'image/avif'], ['.gif', 'image/gif'], ['.heic', 'image/jpeg'], ['.heif', 'image/jpeg'],
])
const route = '/api/photos'
const maxHeicBytes = 32 * 1024 * 1024
const maxCachedBytes = 32 * 1024 * 1024

type PhotoFile = { mime: string; heic: boolean; size: number; modified: number } &
  ({ path: string } | { driveId: string; version: string })
type PhotoIndex = { folder: string; collection: PhotoCollection; files: Map<string, PhotoFile> }
type IndexedPhoto = { id: string; info: PhotoFile; name: string }

const browserMimeTypes = new Set(mimeTypes.values())

async function readHeic(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const next = await reader.read()
      if (next.done) return Buffer.concat(chunks, length)
      length += next.value.byteLength
      if (length > maxHeicBytes) {
        await reader.cancel()
        throw new Error('HEIC photo is too large')
      }
      chunks.push(next.value)
    }
  } finally {
    reader.releaseLock()
  }
}

function isInside(parent: string, child: string) {
  const subpath = relative(parent, child)
  return !isAbsolute(subpath) && subpath !== '..' && !subpath.startsWith('..' + sep)
}

export function photoLibrary(project: string, env: Record<string, string>, allowedHosts: string[], drive: DrivePhotoAccess): Plugin {
  const configuredPath = env.FAMILY_BOARD_PHOTOS_DIR?.trim()
  const driveFolder = env.FAMILY_BOARD_DRIVE_FOLDER_ID?.trim()
  const localFolder = resolve(project, 'photos.local')
  const folder = configuredPath ? resolve(project, configuredPath) : localFolder
  const usesLocalFolder = folder === localFolder
  // The alternate folder lives outside the app so private photos cannot enter the Vite public build.
  const validFolder = usesLocalFolder || Boolean(configuredPath && isAbsolute(configuredPath) && !isInside(project, folder))
  const source = driveFolder ? 'drive' : usesLocalFolder ? 'local' : 'configured'
  let index: PhotoIndex | undefined
  let scanAt = 0
  let scanning: Promise<PhotoIndex> | undefined
  const cachedJpegs = new Map<string, Buffer>()
  let cachedBytes = 0
  let waitForConversion: Promise<unknown> = Promise.resolve()
  const jobs = new Map<string, Promise<Buffer>>()

  function empty(status: 'empty' | 'unavailable' | 'connect'): PhotoIndex {
    return { folder: '', collection: { source, status, photos: [] }, files: new Map() }
  }

  function buildIndex(items: IndexedPhoto[], folder: string): PhotoIndex {
    items.sort((a, b) => b.info.modified - a.info.modified || a.name.localeCompare(b.name))
    const photos = items.map(({ id, name }) => ({ id, name, url: route + '/image/' + id }))
    return { folder, collection: { source, status: photos.length ? 'ready' : 'empty', photos },
      files: new Map(items.map(({ id, info }) => [id, info])) }
  }

  async function scanDrive(folder: string): Promise<PhotoIndex> {
    try {
      const items = (await listDrivePhotos(drive.fetch, folder)).flatMap((file): IndexedPhoto[] => {
        if (!file.mimeType.startsWith('image/') && file.mimeType !== 'application/octet-stream') return []
        const extension = extname(file.name).toLowerCase()
        const heic = /^image\/hei[cf](?:-sequence)?$/.test(file.mimeType) ||
          (file.mimeType === 'application/octet-stream' && (extension === '.heic' || extension === '.heif'))
        const mime = heic ? 'image/jpeg' : browserMimeTypes.has(file.mimeType) ? file.mimeType
          : file.mimeType === 'application/octet-stream' ? mimeTypes.get(extension) : undefined
        const size = Number(file.size)
        const modified = Date.parse(file.modifiedTime)
        if (!mime || !Number.isSafeInteger(size) || size <= 0 || !Number.isFinite(modified) || !file.version ||
          (heic && size > maxHeicBytes)) return []
        const id = createHash('sha256').update('drive\0' + folder + '\0' + file.id + '\0' + file.version).digest('hex').slice(0, 32)
        return [{ id, name: basename(file.name, extname(file.name)), info: { driveId: file.id, version: file.version, mime, heic, size, modified } }]
      })
      return buildIndex(items, folder)
    } catch { return empty(drive.connected() ? 'unavailable' : 'connect') }
  }

  async function scan(): Promise<PhotoIndex> {
    if (driveFolder) return isDriveId(driveFolder) ? scanDrive(driveFolder) : empty('unavailable')
    if (!validFolder) return empty('unavailable')
    try {
      const resolvedFolder = await realpath(folder)
      const resolvedProject = await realpath(project)
      if (usesLocalFolder ? resolvedFolder !== resolve(resolvedProject, 'photos.local') : isInside(resolvedProject, resolvedFolder)) {
        return empty('unavailable')
      }
      const candidates = (await readdir(resolvedFolder, { withFileTypes: true }))
        .filter(file => file.isFile() && mimeTypes.has(extname(file.name).toLowerCase()))
      const items = (await Promise.all(candidates.map(async entry => {
        const file = resolve(resolvedFolder, entry.name)
        try {
          const stat = await lstat(file)
          if (!stat.isFile() || !stat.size) return undefined
          const extension = extname(entry.name).toLowerCase()
          const heic = extension === '.heic' || extension === '.heif'
          if (heic && stat.size > maxHeicBytes) return undefined
          const id = createHash('sha256').update(file).update('\0' + stat.size + '\0' + stat.mtimeMs).digest('hex').slice(0, 32)
          const info: PhotoFile = { path: file, mime: mimeTypes.get(extension)!, heic, size: stat.size, modified: stat.mtimeMs }
          return { id, info, name: basename(entry.name, extname(entry.name)) }
        } catch { return undefined }
      }))).filter(item => item !== undefined)
      return buildIndex(items, resolvedFolder)
    } catch (error) {
      if (usesLocalFolder && (error as NodeJS.ErrnoException).code === 'ENOENT') return empty('empty')
      return empty('unavailable')
    }
  }

  function getIndex() {
    if (driveFolder && isDriveId(driveFolder) && !drive.connected()) return Promise.resolve(empty('connect'))
    if (index && index.collection.status !== 'connect' && Date.now() - scanAt < 12_000) return Promise.resolve(index)
    scanning ??= scan().then(result => {
      index = result
      scanAt = Date.now()
      return result
    }).finally(() => { scanning = undefined })
    return scanning
  }

  function jpegFor(id: string, input: () => Promise<string | Buffer>) {
    const cached = cachedJpegs.get(id)
    if (cached) return Promise.resolve(cached)
    const previous = jobs.get(id)
    if (previous) return previous
    if (jobs.size >= 8) return Promise.reject(new Error('Photo conversion queue is full'))
    const job = waitForConversion.then(input).then(source => new Promise<Buffer>((fulfill, reject) => {
      const worker = new Worker(resolve(project, 'photo-converter.cjs'), { workerData: source })
      const timer = setTimeout(() => { reject(new Error('Photo conversion timed out')); void worker.terminate() }, 20_000)
      worker.once('message', result => {
        clearTimeout(timer)
        if (result instanceof Uint8Array) fulfill(Buffer.from(result))
        else reject(new Error('Unable to convert this HEIC photo'))
      })
      worker.once('error', reject)
      worker.once('exit', () => { clearTimeout(timer); reject(new Error('Photo conversion ended')) })
    })).then(buffer => {
      if (buffer.length <= maxCachedBytes) {
        while (cachedBytes + buffer.length > maxCachedBytes) {
          const oldest = cachedJpegs.keys().next().value as string
          cachedBytes -= cachedJpegs.get(oldest)!.length
          cachedJpegs.delete(oldest)
        }
        cachedJpegs.set(id, buffer)
        cachedBytes += buffer.length
      }
      return buffer
    }).finally(() => { jobs.delete(id) })
    jobs.set(id, job)
    waitForConversion = job.catch(() => undefined)
    return job
  }

  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
    if (pathname !== route && !pathname.startsWith(route + '/')) return next()
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const stop = (status: number) => { res.statusCode = status; res.end() }
    const host = req.headers.host ?? ''
    const local = /^(?:127\.0\.0\.1|localhost):\d{1,5}$/.test(host)
    if ((!local && !allowedHosts.includes(host)) || req.headers['sec-fetch-site'] === 'cross-site') return stop(403)
    if (req.method !== 'GET' && req.method !== 'HEAD') return stop(405)

    void (async () => {
      const library = await getIndex()
      if (pathname === route) {
        res.setHeader('Content-Type', 'application/json')
        return res.end(req.method === 'GET' ? JSON.stringify(library.collection) : undefined)
      }
      const id = pathname.match(/^\/api\/photos\/image\/([a-f0-9]{32})$/)?.[1]
      const photo = id && library.files.get(id)
      if (!id || !photo) return stop(404)
      let path: string | undefined
      if ('path' in photo) {
        path = await realpath(photo.path)
        const stat = await lstat(photo.path)
        if (dirname(path) !== library.folder || !stat.isFile() ||
          stat.size !== photo.size || stat.mtimeMs !== photo.modified) return stop(404)
      } else if (!await drivePhotoIsCurrent(drive.fetch, library.folder, photo.driveId, photo.version)) return stop(404)

      res.setHeader('Content-Type', photo.mime)
      res.setHeader('Cache-Control', 'driveId' in photo ? 'private, no-store' : 'private, no-cache')
      const etag = '"' + id + '"'
      res.setHeader('ETag', etag)
      if (req.headers['if-none-match'] === etag) return stop(304)
      if (photo.heic) {
        const jpeg = await jpegFor(id, async () => 'driveId' in photo
          ? readHeic(await drivePhotoMedia(drive.fetch, photo.driveId, AbortSignal.timeout(25_000)))
          : path!)
        res.setHeader('Content-Length', jpeg.length)
        return res.end(req.method === 'GET' ? jpeg : undefined)
      }
      if (req.method === 'HEAD') {
        res.setHeader('Content-Length', photo.size)
        return res.end()
      }
      const cancel = new AbortController()
      res.once('close', () => cancel.abort())
      const body = 'driveId' in photo
        ? Readable.fromWeb(await drivePhotoMedia(drive.fetch, photo.driveId, AbortSignal.any([cancel.signal, AbortSignal.timeout(35_000)])))
        : createReadStream(path!)
      if (path) res.setHeader('Content-Length', photo.size)
      res.once('close', () => body.destroy())
      body.once('error', () => {
        if (res.headersSent) res.destroy()
        else { res.removeHeader('Content-Length'); stop(404) }
      })
      body.pipe(res)
    })().catch(() => {
      if (res.headersSent) res.destroy()
      else { res.removeHeader('Content-Length'); stop(404) }
    })
  }

  return {
    name: 'family-board-photos',
    configureServer(server) { server.middlewares.use(middleware) },
    configurePreviewServer(server) { server.middlewares.use(middleware) },
  }
}
