import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { atomic, boardApi } from './board-api.js'
import { readEventBody } from './google-calendar-events.js'
import { billKinds } from './src/bill-types.js'
import type { Bill, BillChange, Bills } from './src/bill-types.js'
import { dateString } from './src/household-types.js'
import { accountSchema, financeAccounts } from './finance-accounts.js'

const sessionLength = 15 * 60_000
const attemptWindow = 5 * 60_000
const invalid = (error: string, status = 400) => ({ status, data: { error } })
const dollars = (amount: unknown): amount is number =>
  typeof amount === 'number' && Number.isSafeInteger(amount) && amount >= 0 && amount <= 100_000_000
const id = (value: unknown) => typeof value === 'string' && /^[a-f0-9-]{36}$/i.test(value)
const pinFormat = (pin: unknown): pin is string => typeof pin === 'string' && /^\d{6,12}$/.test(pin)

function billFields(raw: unknown): Bill | undefined {
  if (!raw || typeof raw !== 'object') return
  const { id: key, title, kind, due, amount, paid } = raw as Bill
  if (!id(key) || typeof title !== 'string' || !title.trim() || title.length > 120 || !billKinds.includes(kind) ||
    !dateString(due) || !dollars(amount) || typeof paid !== 'boolean') return
  return { id: key, title: title.trim(), kind, due, amount, paid }
}

function state(db: DatabaseSync): Bills {
  return JSON.parse(String(db.prepare('SELECT data FROM bills_data WHERE id = 1').get()?.data)) as Bills
}

export function financeStore(project: string, allowedHosts: string[], env: Record<string, string> = {}) {
  const sessions = new Map<string, number>()
  const accounts = financeAccounts(env)
  return boardApi(project, allowedHosts, 'bills', `
    CREATE TABLE IF NOT EXISTS bills_pin (
      id INTEGER PRIMARY KEY CHECK (id = 1), salt TEXT NOT NULL, hash TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, since INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS bills_data (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL);
    INSERT OR IGNORE INTO bills_data VALUES (1, '{"revision":0,"budget":0,"items":[]}');
    ${accountSchema}
  `, async ({ req, path, db, local }) => {
    const onHost = local && !req.headers.forwarded && !req.headers['x-forwarded-for'] &&
      !req.headers['x-forwarded-host'] && !req.headers['x-forwarded-proto'] && !req.headers['tailscale-user-login']
    const existing = () => db.prepare('SELECT salt, hash, attempts, since FROM bills_pin WHERE id = 1').get()
    if (path === '/status' && req.method === 'GET') return { data: { configured: Boolean(existing()), canSetup: onHost } }
    if (path === '/setup' && req.method === 'POST') {
      if (!onHost) return invalid('Set up the bills PIN on the wall PC.', 403)
      const body = await readEventBody(req, 1024) as { pin?: unknown }
      if (!pinFormat(body?.pin)) return invalid('Choose a PIN with 6 to 12 digits.')
      const pin = body.pin
      return atomic(db, 'write', () => {
        if (existing()) return invalid('A bills PIN is already set.', 409)
        const salt = randomBytes(24).toString('hex')
        db.prepare('INSERT INTO bills_pin (id, salt, hash) VALUES (1, ?, ?)').run(salt, scryptSync(pin, salt, 32).toString('hex'))
        return { data: { configured: true, canSetup: true } }
      })
    }
    if (path === '/unlock' && req.method === 'POST') {
      const body = await readEventBody(req, 1024) as { pin?: unknown }
      if (!pinFormat(body?.pin)) return invalid('Enter the 6- to 12-digit PIN.')
      const pin = body.pin
      const now = Date.now()
      return atomic(db, 'write', () => {
        const row = existing()
        if (!row) return invalid('Set up the bills PIN on the wall PC.', 403)
        const since = Number(row.since)
        const active = now - since < attemptWindow
        const attempts = active ? Number(row.attempts) : 0
        if (attempts >= 5) return invalid('Too many attempts. Try again in a few minutes.', 429)
        const hash = scryptSync(pin, String(row.salt), 32)
        if (!timingSafeEqual(hash, Buffer.from(String(row.hash), 'hex'))) {
          db.prepare('UPDATE bills_pin SET attempts = ?, since = ? WHERE id = 1').run(attempts + 1, active ? since : now)
          return invalid('That PIN did not match.', 401)
        }
        db.prepare('UPDATE bills_pin SET attempts = 0, since = 0 WHERE id = 1').run()
        for (const [token, expiresAt] of sessions) if (expiresAt <= now) sessions.delete(token)
        const token = randomBytes(32).toString('base64url')
        const expiresAt = now + sessionLength
        sessions.set(token, expiresAt)
        return { data: { token, expiresAt, bills: state(db) } }
      })
    }
    const token = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1] ?? ''
    const active = () => (sessions.get(token) ?? 0) > Date.now()
    if (!active()) {
      sessions.delete(token)
      return invalid('Enter the PIN to open Finances.', 401)
    }
    if (path === '/lock' && req.method === 'POST') {
      sessions.delete(token)
      return { data: {} }
    }
    if (path === '/accounts' || path.startsWith('/accounts/')) return accounts(req, path, db, onHost, active)
    if (!path && req.method === 'GET') return { data: state(db) }
    if (path || req.method !== 'PUT') return invalid('Action unavailable.', 405)
    const change = await readEventBody(req, 8_192) as BillChange
    if (!active()) return invalid('Reopen Finances to save changes.', 401)
    return atomic(db, 'write', () => {
      const current = state(db)
      if (!change || typeof change !== 'object' || !Number.isSafeInteger(change.revision)) return invalid('Review your changes and try again.')
      if (change.revision !== current.revision) {
        return { status: 409, data: { error: 'Another device updated Finances. Review the latest information and try again.', bills: current } }
      }
      if (change.action === 'budget' && dollars(change.budget)) current.budget = change.budget
      else if (change.action === 'save') {
        const item = billFields(change.item)
        if (!item) return invalid('Check the bill name, amount, and due date.')
        const index = current.items.findIndex(existing => existing.id === item.id)
        if (index >= 0) current.items[index] = item
        else if (current.items.length < 500) current.items.push(item)
        else return invalid('Remove an old entry before adding a new one.')
      } else if (change.action === 'paid' && id(change.id) && typeof change.paid === 'boolean') {
        const item = current.items.find(item => item.id === change.id)
        if (!item) return invalid('This bill has already been removed.', 404)
        item.paid = change.paid
      } else if (change.action === 'delete' && id(change.id)) {
        current.items = current.items.filter(item => item.id !== change.id)
      } else return invalid('Review your changes and try again.')
      current.revision++
      db.prepare('UPDATE bills_data SET data = ? WHERE id = 1').run(JSON.stringify(current))
      return { data: current }
    })
  })
}
