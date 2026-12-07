import { randomUUID } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { DatabaseSync } from 'node:sqlite'
import { atomic } from './board-api.js'
import { readEventBody } from './google-calendar-events.js'
import { financePlaid, plaidAccountKind } from './finance-plaid.js'
import { accountKinds } from './src/finance-accounts-types.js'
import type { AccountLedger, FinanceAccount } from './src/finance-accounts-types.js'
import { dateString } from './src/household-types.js'

export const accountSchema = `
  CREATE TABLE IF NOT EXISTS finance_account (
    id TEXT PRIMARY KEY, institution TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL,
    balance INTEGER, date TEXT, connection TEXT, version INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS finance_connection (
    id TEXT PRIMARY KEY, institution TEXT NOT NULL, token TEXT NOT NULL, environment TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS finance_connector_user (
    id INTEGER PRIMARY KEY CHECK (id = 1), value TEXT NOT NULL
  );
`

const fail = (error: string, status = 400) => ({ status, data: { error } })
const uuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value)
const validLabel = (value: unknown): value is string => typeof value === 'string' && !!value.trim() && value.length <= 100
const validBalance = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && Math.abs(value) <= 100_000_000_000

export function financeAccounts(env: Record<string, string>) {
  const plaid = financePlaid(env)
  let pending: { token: string; expires: number } | undefined
  let connecting = false
  const busyConnections = new Set<string>()

  function ledger(db: DatabaseSync, onHost: boolean): AccountLedger {
    return atomic(db, 'read', () => ({
      accounts: db.prepare('SELECT * FROM finance_account ORDER BY institution COLLATE NOCASE, name COLLATE NOCASE').all()
        .map(row => ({ ...row, connection: row.connection ?? undefined }) as FinanceAccount),
      connections: db.prepare('SELECT id, institution, environment FROM finance_connection ORDER BY institution').all()
        .map(row => ({ id: String(row.id), institution: String(row.institution), sandbox: row.environment === 'sandbox',
          manageable: onHost && plaid?.environment === row.environment })),
      connector: Boolean(plaid && onHost),
      pending: Boolean(plaid && onHost && pending && pending.expires > Date.now()),
    }))
  }

  async function sync(db: DatabaseSync, connector: NonNullable<typeof plaid>, id: string, institution: string, access: string) {
    const { accounts } = await connector.accounts(access)
    const date = new Date().toLocaleDateString('sv-SE')
    atomic(db, 'write', () => {
      db.prepare('DELETE FROM finance_account WHERE connection = ?').run(id)
      const insert = db.prepare(`INSERT INTO finance_account (id,institution,name,kind,balance,date,connection)
        VALUES (?,?,?,?,?,?,?)`)
      for (const account of accounts) {
        const cents = typeof account.balances.current === 'number' ? Math.round(account.balances.current * 100) : null
        insert.run(id + ':' + account.account_id, institution, account.name, plaidAccountKind(account),
          account.balances.iso_currency_code === 'USD' && validBalance(cents) ? cents : null, date, id)
      }
    })
  }

  return async (req: IncomingMessage, path: string, db: DatabaseSync, onHost: boolean, active: () => boolean) => {
    if (path === '/accounts' && req.method === 'GET') return { data: ledger(db, onHost) }
    if (req.method !== 'POST') return fail('Action unavailable.', 405)
    const body = await readEventBody(req, 4096) as Record<string, unknown> | null
    if (!active()) return fail('Reopen Finances to continue.', 401)
    if (!body || typeof body !== 'object') return fail('Review your entries.')

    if (path === '/accounts') {
      const { action, id, institution, name, kind, balance, date, version } = body
      if (!uuid(id) || !Number.isSafeInteger(version)) return fail('Review your account details.')
      if (action === 'save' && (!validLabel(institution) || !validLabel(name) ||
        !accountKinds.some(value => value === kind) || !validBalance(balance) || !dateString(date))) {
        return fail('Enter an institution, account name, USD balance, and valid balance date.')
      }
      if (action !== 'save' && action !== 'delete') return fail('Action unavailable.', 405)
      const saved = atomic(db, 'write', () => {
        const current = db.prepare('SELECT connection, version FROM finance_account WHERE id = ?').get(id)
        if (current?.connection || version !== (current?.version ?? 0)) return false
        if (action === 'delete') db.prepare('DELETE FROM finance_account WHERE id = ?').run(id)
        else db.prepare(`INSERT INTO finance_account (id,institution,name,kind,balance,date) VALUES (?,?,?,?,?,?)
          ON CONFLICT(id) DO UPDATE SET institution=excluded.institution, name=excluded.name,
          kind=excluded.kind, balance=excluded.balance, date=excluded.date, version=finance_account.version+1`)
          .run(id, String(institution).trim(), String(name).trim(), String(kind), Number(balance), String(date))
        return true
      })
      if (!saved) return fail('This account changed. Reload accounts before trying again.', 409)
      return { data: ledger(db, onHost) }
    }

    if (!plaid || !onHost) return fail('Bank linking is available on the Family Board PC when Plaid is configured.', 403)
    if (path === '/accounts/link' || path === '/accounts/finish' || path === '/accounts/cancel') {
      if (connecting) return fail('A connection request is already running.', 409)
      connecting = true
      try {
        if (path === '/accounts/cancel') {
          pending = undefined
          return { data: ledger(db, onHost) }
        }
        if (path === '/accounts/link') {
          if (pending && pending.expires > Date.now()) return fail('Finish or cancel the existing connection first.', 409)
          const product = body.product
          if (product !== 'transactions' && product !== 'investments') return fail('Choose an account type to connect.')
          db.prepare('INSERT OR IGNORE INTO finance_connector_user VALUES (1, ?)').run(randomUUID())
          const user = String(db.prepare('SELECT value FROM finance_connector_user WHERE id = 1').get()?.value)
          const link = await plaid.start(user, product)
          const url = new URL(link.hosted_link_url)
          if (url.protocol !== 'https:' || !(url.hostname === 'plaid.com' || url.hostname.endsWith('.plaid.com')) || url.username || url.password) {
            throw new Error('Unexpected Plaid Link URL')
          }
          if (!active()) return fail('Reopen Finances to continue.', 401)
          pending = { token: link.link_token, expires: Date.parse(link.expiration) }
          return { data: { url: url.href } }
        }
        if (!pending || pending.expires <= Date.now()) return fail('Start a new connection.')
        const result = await plaid.finish(pending.token)
        const completed = result.link_sessions.flatMap(session => session.results?.item_add_results ??
          (session.on_success ? [session.on_success] : [])).find(item => item.public_token)
        if (!completed) return fail('Complete the Plaid sign-in, then select Finish connection again.', 409)
        if (!active()) return fail('Reopen Finances to continue.', 401)
        const grant = await plaid.exchange(completed.public_token)
        const institution = completed.institution?.name?.trim().slice(0, 100) || 'Connected institution'
        db.prepare('INSERT OR IGNORE INTO finance_connection VALUES (?,?,?,?)')
          .run(grant.item_id, institution, plaid.seal(grant.access_token), plaid.environment)
        pending = undefined
        try {
          await sync(db, plaid, grant.item_id, institution, grant.access_token)
        } catch {
          return { data: { ...ledger(db, onHost), warning: 'Connected. Select Refresh balances to retry the first import.' } }
        }
        return { data: ledger(db, onHost) }
      } catch {
        return fail('Plaid could not complete this step. Check the connector setup or try again.', 502)
      } finally { connecting = false }
    }

    if (path !== '/accounts/refresh' && path !== '/accounts/disconnect') return fail('Action unavailable.', 405)
    const id = body.id
    if (typeof id !== 'string' || id.length > 200) return fail('Choose a connection.')
    const connection = db.prepare('SELECT * FROM finance_connection WHERE id = ? AND environment = ?').get(id, plaid.environment)
    if (!connection) return fail('Connection unavailable for this Plaid environment.', 404)
    if (busyConnections.has(id)) return fail('A request is already running for this connection.', 409)
    busyConnections.add(id)
    try {
      const access = plaid.unseal(String(connection.token))
      if (path === '/accounts/refresh') await sync(db, plaid, id, String(connection.institution), access)
      else {
        await plaid.remove(access)
        atomic(db, 'write', () => {
          db.prepare('DELETE FROM finance_account WHERE connection = ?').run(id)
          db.prepare('DELETE FROM finance_connection WHERE id = ?').run(id)
        })
      }
      return { data: ledger(db, onHost) }
    } catch {
      return fail('Plaid could not update this connection. Try again or check access in your bank app.', 502)
    } finally { busyConnections.delete(id) }
  }
}
