import { mkdirSync } from 'node:fs'
import type { IncomingMessage } from 'node:http'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Connect, Plugin } from 'vite'

export function atomic<T>(db: DatabaseSync, mode: 'read' | 'write', work: () => T): T {
  db.exec(mode === 'write' ? 'BEGIN IMMEDIATE' : 'BEGIN')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

type Reply = { data: object; status?: number }
type Context = { req: IncomingMessage; path: string; local: boolean; db: DatabaseSync }

export function boardApi(project: string, allowedHosts: string[], name: string, schema: string, handle: (context: Context) => Promise<Reply> | Reply): Plugin {
  let database: DatabaseSync | undefined
  const route = '/api/' + name
  const dir = resolve(project, '.family-board.local')

  function open() {
    if (database) return database
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const db = new DatabaseSync(resolve(dir, name + '.sqlite'))
    try {
      db.exec('PRAGMA busy_timeout = 2000;')
      db.exec(schema)
      database = db
      return db
    } catch (error) {
      db.close()
      throw error
    }
  }
  function close() {
    database?.close()
    database = undefined
  }

  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
    if (pathname !== route && !pathname.startsWith(route + '/')) return next()
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const send = (reply: Reply) => {
      res.statusCode = reply.status ?? 200
      res.end(JSON.stringify(reply.data))
    }
    const host = req.headers.host ?? ''
    const local = /^(?:127\.0\.0\.1|localhost):\d{1,5}$/.test(host)
    const origin = local ? 'http://' + host : allowedHosts.includes(host) ? 'https://' + host : ''
    if (!origin || req.headers['sec-fetch-site'] === 'cross-site' ||
      (req.method !== 'GET' && req.headers.origin !== origin)) return send({ status: 403, data: { error: 'Open Family Board directly to use this feature.' } })
    if ((req.method === 'POST' || req.method === 'PUT') && !/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) {
      return send({ status: 415, data: { error: 'Expected JSON.' } })
    }
    void Promise.resolve().then(() => handle({ req, path: pathname.slice(route.length), local, db: open() }))
      .then(send, () => send({ status: 503, data: { error: 'Family Board could not save or load this information. Try again.' } }))
  }

  return {
    name: 'family-board-' + name,
    configureServer(server) { server.middlewares.use(middleware); server.httpServer?.once('close', close) },
    configurePreviewServer(server) { server.middlewares.use(middleware); server.httpServer.once('close', close) },
  }
}
