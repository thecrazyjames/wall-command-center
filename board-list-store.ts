import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Connect, Plugin } from 'vite'
import { readEventBody } from './google-calendar-events.js'
import { maxGroceryText, maxNoteText } from './src/grocery-types.js'
import type { GrocerySnapshot } from './src/grocery-types.js'
import { groceryNameKey, isGroceryCategory } from './src/grocery-catalog.js'
import { atomic } from './board-api.js'

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
class EntryConflict extends Error {}

function entryInput(value: unknown, maxText: number, isGrocery: boolean) {
  if (!value || typeof value !== 'object') return
  const { id, text, category } = value as { id?: unknown; text?: unknown; category?: unknown }
  const trimmed = typeof text === 'string' ? text.trim() : ''
  if (typeof id === 'string' && uuid.test(id) && trimmed && trimmed.length <= maxText &&
    (!isGrocery || category === undefined || isGroceryCategory(category))) {
    return { id, text: trimmed, category: isGrocery && isGroceryCategory(category) ? category : null }
  }
}

export function boardListStore(project: string, allowedHosts: string[], collection: 'groceries' | 'notes'): Plugin & { read: () => GrocerySnapshot } {
  const route = '/api/' + collection
  const isGrocery = collection === 'groceries'
  const maxText = isGrocery ? maxGroceryText : maxNoteText
  const label = isGrocery ? 'shared grocery list' : 'family notes'
  const itemsTable = isGrocery ? 'grocery_items' : 'note_items'
  const revisionTable = isGrocery ? 'grocery_revision' : 'note_revision'
  let database: DatabaseSync | undefined
  const dataDir = resolve(project, '.family-board.local')

  function open() {
    if (database) return database
    mkdirSync(dataDir, { recursive: true, mode: 0o700 })
    const db = new DatabaseSync(resolve(dataDir, collection + '.sqlite'))
    try {
      db.exec(`
        PRAGMA busy_timeout = 2000;
        CREATE TABLE IF NOT EXISTS ${itemsTable} (
          id TEXT NOT NULL UNIQUE, text TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, removed INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS ${revisionTable} (id INTEGER PRIMARY KEY CHECK (id = 1), revision INTEGER NOT NULL);
        INSERT OR IGNORE INTO ${revisionTable} VALUES (1, 0);
      `)
      if (isGrocery) atomic(db, 'write', () => {
        const columns = db.prepare('PRAGMA table_info(grocery_items)').all()
        if (!columns.some(column => column.name === 'category')) db.exec('ALTER TABLE grocery_items ADD COLUMN category TEXT')
      })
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

  function snapshot(change?: (db: DatabaseSync) => boolean): GrocerySnapshot {
    const db = open()
    db.exec(change ? 'BEGIN IMMEDIATE' : 'BEGIN')
    try {
      if (change?.(db)) db.exec(`UPDATE ${revisionTable} SET revision = revision + 1 WHERE id = 1`)
      const revision = db.prepare(`SELECT revision FROM ${revisionTable} WHERE id = 1`).get()?.revision as number
      const items = db.prepare(`SELECT id, text, done${isGrocery ? ', category' : ''} FROM ${itemsTable} WHERE removed = 0 ORDER BY rowid`).all()
        .map(item => ({ id: String(item.id), text: String(item.text), done: item.done === 1,
          ...(isGroceryCategory(item.category) && { category: item.category }) }))
      db.exec('COMMIT')
      return { revision, items }
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    const path = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
    if (path !== route && !path.startsWith(route + '/')) return next()
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    function send(status: number, body: object) {
      res.statusCode = status
      res.end(JSON.stringify(body))
    }

    const host = req.headers.host ?? ''
    const local = /^(?:127\.0\.0\.1|localhost):\d{1,5}$/.test(host)
    const origin = local ? 'http://' + host : allowedHosts.includes(host) ? 'https://' + host : null
    if (!origin || req.headers['sec-fetch-site'] === 'cross-site' ||
      (req.method !== 'GET' && req.headers.origin !== origin)) return send(403, { error: 'Open Family Board directly to use ' + label + '.' })

    const itemId = path.slice(route.length + 1)
    void (async () => {
      if (path === route && req.method === 'GET') return send(200, snapshot())
      if (uuid.test(itemId) && req.method === 'DELETE') {
        return send(200, snapshot(db => Boolean(db.prepare(`UPDATE ${itemsTable} SET removed = 1 WHERE id = ? AND removed = 0`).run(itemId).changes)))
      }
      const adding = path === route && req.method === 'POST'
      const restock = isGrocery && path === route + '/restock' && req.method === 'POST'
      const batch = isGrocery && path === route + '/batch' && req.method === 'POST'
      if (!adding && !restock && !batch && !(uuid.test(itemId) && req.method === 'PATCH')) return send(405, { error: 'Action unavailable.' })
      if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) return send(415, { error: 'Expected JSON.' })
      const body = await readEventBody(req, batch ? 24 * 1024 : 4096) as {
        done?: unknown; items?: unknown; text?: unknown; category?: unknown; previous?: { text?: unknown; category?: unknown }
      } | undefined
      if (adding || restock || batch) {
        const inputs: unknown[] = batch ? Array.isArray(body?.items) ? body.items : [] : [body]
        if (!inputs.length || inputs.length > 20) return send(400, { error: 'Choose between 1 and 20 grocery items.' })
        const items = inputs.map(item => entryInput(item, maxText, isGrocery))
        if (items.some(item => !item) || new Set(items.map(item => item?.id)).size !== items.length) {
          return send(400, { error: isGrocery ? 'Check the item name and grocery category.' : `Enter text up to ${maxText} characters.` })
        }
        return send(200, snapshot(db => {
          if (restock) {
            const text = groceryNameKey(items[0]!.text)
            const active = db.prepare(`SELECT text FROM ${itemsTable} WHERE removed = 0 AND done = 0`).all()
            if (active.some(item => groceryNameKey(String(item.text)) === text)) return false
          }
          const insert = db.prepare(isGrocery ? 'INSERT OR IGNORE INTO grocery_items (id, text, category) VALUES (?, ?, ?)'
            : 'INSERT OR IGNORE INTO note_items (id, text) VALUES (?, ?)')
          let changed = false
          for (const item of items) {
            if (item && insert.run(item.id, item.text, ...(isGrocery ? [item.category] : [])).changes) changed = true
          }
          return changed
        }))
      }
      if (body && Object.hasOwn(body, 'text')) {
        const item = entryInput({ ...body, id: itemId }, maxText, isGrocery)
        const previous = entryInput({ ...body.previous, id: itemId }, maxText, isGrocery)
        if (!item || !previous) return send(400, { error: 'Check the text and category, then try again.' })
        return send(200, snapshot(db => {
          const existing = db.prepare(`SELECT text${isGrocery ? ', category' : ''} FROM ${itemsTable} WHERE id = ? AND removed = 0`).get(itemId)
          if (!existing) throw new EntryConflict('This entry was deleted on another device.')
          const category = existing.category ?? null
          if (existing.text === item.text && category === item.category) return false
          if (existing.text !== previous.text || category !== previous.category) {
            throw new EntryConflict('This entry changed on another device. Close the editor and reopen it to see the latest version.')
          }
          const update = isGrocery ? 'UPDATE grocery_items SET text = ?, category = ? WHERE id = ?'
            : 'UPDATE note_items SET text = ? WHERE id = ?'
          return Boolean(db.prepare(update).run(item.text, ...(isGrocery ? [item.category] : []), itemId).changes)
        }))
      }
      if (!isGrocery || typeof body?.done !== 'boolean') return send(400, { error: 'Choose a valid update.' })
      const done = Number(body.done)
      return send(200, snapshot(db => Boolean(db.prepare(`UPDATE ${itemsTable} SET done = ? WHERE id = ? AND removed = 0 AND done <> ?`)
        .run(done, itemId, done).changes)))
    })().catch(error => error instanceof EntryConflict
      ? send(409, { error: error.message })
      : send(503, { error: 'Could not load or update ' + label + '. Try again shortly.' }))
  }

  return {
    name: 'family-board-' + collection,
    read: () => snapshot(),
    configureServer(server) {
      server.middlewares.use(middleware)
      server.httpServer?.once('close', close)
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware)
      server.httpServer.once('close', close)
    },
  }
}
