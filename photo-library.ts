import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, readdir, realpath } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path'
import { Worker } from 'node:worker_threads'
import type { Connect, Plugin } from 'vite'
import type { PhotoCollection } from './src/photo-data.js'

const mimeTypes = new Map([
  ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.png', 'image/png'], ['.webp', 'image/webp'],
  ['.avif', 'image/avif'], ['.gif', 'image/gif'], ['.heic', 'image/jpeg'], ['.heif', 'image/jpeg'],
])
const route = '/api/photos'
const maxHeicBytes = 32 * 1024 * 1024
const maxCachedBytes = 32 * 1024 * 1024

type PhotoFile = { path: string; mime: string; heic: boolean; size: number; modified: number }
type PhotoIndex = { folder: string; collection: PhotoCollection; files: Map<string, PhotoFile> }

function isInside(parent: string, child: string) {
  const subpath = relative(parent, child)
  return !isAbsolute(subpath) && subpath !== '..' && !subpath.startsWith('..' + sep)
}

export function photoLibrary(project: string, configuredPath: string | undefined, allowedHosts: string[]): Plugin {
  const localFolder = resolve(project, 'photos.local')
  const folder = configuredPath ? resolve(project, configuredPath) : localFolder
  const usesLocalFolder = folder === localFolder
  // The alternate folder lives outside the app so private photos cannot enter the Vite public build.
  const validFolder = usesLocalFolder || Boolean(configuredPath && isAbsolute(configuredPath) && !isInside(project, folder))
  const source = usesLocalFolder ? 'local' : 'configured'
  let index: PhotoIndex | undefined
  let scanAt = 0
  let scanning: Promise<PhotoIndex> | undefined
  const cachedJpegs = new Map<string, Buffer>()
  let cachedBytes = 0
  let waitForConversion: Promise<unknown> = Promise.resolve()
  const jobs = new Map<string, Promise<Buffer>>()

  async function scan(): Promise<PhotoIndex> {
    const empty = (status: 'empty' | 'unavailable'): PhotoIndex =>
      ({ folder: '', collection: { source, status, photos: [] }, files: new Map() })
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
        .sort((a, b) => b.info.modified - a.info.modified || a.name.localeCompare(b.name))
      const photos = items.map(({ id, name }) => ({ id, name, url: route + '/image/' + id }))
      return { folder: resolvedFolder, collection: { source, status: photos.length ? 'ready' : 'empty', photos },
        files: new Map(items.map(({ id, info }) => [id, info])) }
    } catch (error) {
      if (usesLocalFolder && (error as NodeJS.ErrnoException).code === 'ENOENT') return empty('empty')
      return empty('unavailable')
    }
  }

  function getIndex() {
    if (index && Date.now() - scanAt < 12_000) return Promise.resolve(index)
    scanning ??= scan().then(result => {
      index = result
      scanAt = Date.now()
      return result
    }).finally(() => { scanning = undefined })
    return scanning
  }

  function jpegFor(id: string, file: string) {
    const cached = cachedJpegs.get(id)
    if (cached) return Promise.resolve(cached)
    const previous = jobs.get(id)
    if (previous) return previous
    if (jobs.size >= 8) return Promise.reject(new Error('Photo conversion queue is full'))
    const job = waitForConversion.then(() => new Promise<Buffer>((fulfill, reject) => {
      const worker = new Worker(resolve(project, 'photo-converter.cjs'), { workerData: { path: file } })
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
      const path = await realpath(photo.path)
      const stat = await lstat(photo.path)
      if (dirname(path) !== library.folder || !stat.isFile() ||
        stat.size !== photo.size || stat.mtimeMs !== photo.modified) return stop(404)

      res.setHeader('Content-Type', photo.mime)
      res.setHeader('Cache-Control', 'private, no-cache')
      const etag = '"' + id + '"'
      res.setHeader('ETag', etag)
      if (req.headers['if-none-match'] === etag) return stop(304)
      if (photo.heic) {
        const jpeg = await jpegFor(id, path)
        res.setHeader('Content-Length', jpeg.length)
        return res.end(req.method === 'GET' ? jpeg : undefined)
      }
      res.setHeader('Content-Length', photo.size)
      if (req.method === 'HEAD') return res.end()
      const body = createReadStream(path)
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
