import { createHash } from 'node:crypto'
import { boardApi } from './board-api.js'
import { readEventBody } from './google-calendar-events.js'
import type { GroceryMailAccess } from './google-grocery-mail.js'
import { groceryListMessage, groceryMessageHeading } from './src/grocery-list-format.js'
import type { GrocerySnapshot } from './src/grocery-types.js'

const sendUrl = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send'
const pending = { error: 'This email is already being sent. Wait a moment and check again.', uncertain: true }
const uncertain = { error: 'Gmail did not confirm the send. Check Gmail Sent before sending again.', uncertain: true }
const schema = `CREATE TABLE IF NOT EXISTS email_attempts (
  id TEXT PRIMARY KEY, created INTEGER NOT NULL, revision INTEGER NOT NULL, include_checked INTEGER NOT NULL,
  status INTEGER NOT NULL, response TEXT NOT NULL
)`

function encodeMessage(sender: string, recipients: string[], message: string) {
  const body = Buffer.from(message.replace(/\n/g, '\r\n')).toString('base64').match(/.{1,76}/g)?.join('\r\n') ?? ''
  const mime = ['From: ' + sender, 'To: ' + recipients.join(',\r\n '), 'Subject: ' + groceryMessageHeading,
    'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', body, ''].join('\r\n')
  return Buffer.from(mime).toString('base64url')
}

async function sendEmail(gmail: GroceryMailAccess, sender: string, recipients: string[], message: string) {
  try {
    const response = await gmail.fetch(sendUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw: encodeMessage(sender, recipients, message) }),
    })
    if (response.ok) {
      const result = await response.json() as { id?: unknown }
      return typeof result?.id === 'string' && result.id ? { status: 200, data: { sent: true } } : { status: 502, data: uncertain }
    }
    const error = await response.json().catch(() => null) as { error?: { errors?: { reason?: string }[]; details?: { reason?: string }[] } } | null
    const reasons = [...(error?.error?.errors ?? []), ...(error?.error?.details ?? [])].map(entry => entry.reason)
    if (response.status === 429 || reasons.some(reason => reason && /quota|limit/i.test(reason))) {
      return { status: 429, data: { error: 'Gmail is limiting sends for this account. Try again later or open an email draft.' } }
    }
    if (reasons.includes('accessNotConfigured') || reasons.includes('SERVICE_DISABLED')) {
      return { status: 503, data: { error: 'Enable the Gmail API in the Google Cloud project, then try again.', retrySafe: true } }
    }
    if (response.status === 401 || response.status === 403) {
      return { status: 403, data: { error: 'Gmail denied permission. Reconnect Gmail in Settings and allow sending.' } }
    }
    if (response.status < 500) return { status: 422, data: { error: 'Gmail rejected the email. Open an email draft to share the list.' } }
  } catch {
    if (!gmail.connected()) return { status: 401, data: { error: 'Gmail authorization expired. Reconnect Gmail in Settings.' } }
  }
  return { status: 502, data: uncertain }
}

export function groceryEmail(project: string, allowedHosts: string[], gmail: GroceryMailAccess, readList: () => GrocerySnapshot) {
  return boardApi(project, allowedHosts, 'grocery-email', schema, async ({ req, path, db }) => {
    if (path === '/status' && req.method === 'GET') {
      return { data: { configured: gmail.configured, connected: gmail.connected(), recipient: gmail.sender ?? null, recipients: gmail.recipients,
        canConnectHere: /^127\.0\.0\.1:\d{1,5}$/.test(req.headers.host ?? '') } }
    }
    if (path !== '' || req.method !== 'POST') return { status: 404, data: { error: 'Unknown grocery email action.' } }
    const { id, revision, includeChecked, recipients: selection } = (await readEventBody(req, 4096) ?? {}) as Record<string, unknown>
    if (typeof id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id) ||
        typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0 || typeof includeChecked !== 'boolean') {
      return { status: 400, data: { error: 'Open Share list and review the grocery list before emailing it.' } }
    }
    const { sender } = gmail
    const recipients: string[] = selection === undefined ? (sender ? [sender] : [])
      : Array.isArray(selection) && selection.length > 0 && selection.length <= gmail.recipients.length &&
        selection.every((address: unknown) => typeof address === 'string' && gmail.recipients.includes(address)) &&
        new Set(selection).size === selection.length ? [...selection].sort() : []
    if (selection !== undefined && !recipients.length) {
      return { status: 400, data: { error: 'Choose a saved email recipient in Share list.' } }
    }
    const recipientKey = createHash('sha256').update(JSON.stringify([sender, recipients])).digest('hex')
    const now = Date.now()
    const matchesChecked = Number(includeChecked)
    const attemptId = id
    const lookup = db.prepare('SELECT * FROM email_attempts WHERE id = ?')
    function previousSend() {
      const previous = lookup.get(attemptId)
      if (!previous) return null
      const response = JSON.parse(String(previous.response))
      const matchesRecipients = response.recipientKey === undefined
        ? recipients.length === 1 && recipients[0] === sender : response.recipientKey === recipientKey
      if (previous.revision !== revision || previous.include_checked !== matchesChecked || !matchesRecipients) {
        return { status: 409, data: { error: 'This email attempt belongs to a different list or recipient. Close Share list and reopen it.' } }
      }
      if (previous.status === 409 && now - Number(previous.created) > 30_000) return { status: 502, data: uncertain }
      return { status: Number(previous.status), data: response.recipientKey === undefined ? response : response.data }
    }
    const previous = previousSend()
    if (previous) return previous
    if (!sender || !gmail.connected()) return { status: 401, data: { error: 'Connect Gmail in Settings to send a grocery email.' } }
    const list = readList()
    if (list.revision !== revision) return { status: 409, data: { error: 'Groceries changed on another device. Reopen Share list to review the updated list.' } }
    const message = groceryListMessage(list.items, includeChecked)
    if (!message) return { status: 400, data: { error: 'Include at least one grocery item before sending.' } }
    db.prepare('DELETE FROM email_attempts WHERE created < ?').run(now - 7 * 86_400_000)
    const { changes } = db.prepare('INSERT OR IGNORE INTO email_attempts VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, now, revision, matchesChecked, 409, JSON.stringify({ recipientKey, data: pending }))
    if (!changes) return previousSend() ?? { status: 502, data: uncertain }
    const result = await sendEmail(gmail, sender, recipients, message)
    db.prepare('UPDATE email_attempts SET status = ?, response = ? WHERE id = ?')
      .run(result.status, JSON.stringify({ recipientKey, data: result.data }), id)
    return result
  })
}
