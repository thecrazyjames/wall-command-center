import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import type { AccountKind } from './src/finance-accounts-types.js'

type PlaidAccount = {
  account_id: string; name: string; type: string; subtype?: string
  balances: { current: number | null; iso_currency_code: string | null }
}
export type PlaidLinkResult = { public_token: string; institution?: { name?: string } }

export function plaidAccountKind(account: PlaidAccount): AccountKind {
  if (account.type === 'credit') return 'Credit card'
  if (account.type === 'loan') return 'Loan'
  if (account.type === 'depository') return 'Cash'
  if (account.subtype === '529') return 'Education'
  if (/^(401[ak]|403b|457b|ira|roth.*|sep ira|simple ira|pension|retirement)$/i.test(account.subtype ?? '')) return 'Retirement'
  return account.type === 'investment' ? 'Investment' : 'Other asset'
}

export function financePlaid(env: Record<string, string>) {
  const environment = env.FAMILY_BOARD_PLAID_ENV
  const client = env.FAMILY_BOARD_PLAID_CLIENT_ID
  const secret = env.FAMILY_BOARD_PLAID_SECRET
  const keyHex = env.FAMILY_BOARD_PLAID_KEY ?? ''
  if (!(environment === 'sandbox' || environment === 'production') || !client || !secret || !/^[a-f0-9]{64}$/i.test(keyHex)) return
  const key = Buffer.from(keyHex, 'hex')

  async function call<T>(path: string, body: object) {
    const response = await fetch('https://' + environment + '.plaid.com' + path, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12_000),
      headers: { 'Content-Type': 'application/json', 'PLAID-CLIENT-ID': client!, 'PLAID-SECRET': secret!, 'Plaid-Version': '2020-09-14' },
      body: JSON.stringify(body),
    })
    if (!response.ok) throw new Error('Plaid request failed')
    return await response.json() as T
  }

  function seal(token: string) {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    const data = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()])
    return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')
  }

  function unseal(sealed: string) {
    const data = Buffer.from(sealed, 'base64')
    const cipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12))
    cipher.setAuthTag(data.subarray(12, 28))
    return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString('utf8')
  }

  return {
    seal, unseal, environment,
    start: (user: string, product: 'transactions' | 'investments') => call<{ link_token: string; hosted_link_url: string; expiration: string }>('/link/token/create', {
      client_name: 'Family Board', user: { client_user_id: user }, country_codes: ['US'], language: 'en',
      products: [product], hosted_link: {},
    }),
    finish: (linkToken: string) => call<{ link_sessions: { results?: { item_add_results?: PlaidLinkResult[] }; on_success?: PlaidLinkResult }[] }>(
      '/link/token/get', { link_token: linkToken }),
    exchange: (publicToken: string) => call<{ access_token: string; item_id: string }>('/item/public_token/exchange', { public_token: publicToken }),
    accounts: (token: string) => call<{ accounts: PlaidAccount[] }>('/accounts/get', { access_token: token }),
    remove: (token: string) => call('/item/remove', { access_token: token }),
  }
}
