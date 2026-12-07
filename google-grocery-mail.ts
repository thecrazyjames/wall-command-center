import { resolve } from 'node:path'
import { googleOAuthSession } from './google-oauth-session.js'

const defaultScope = 'https://www.googleapis.com/auth/gmail.send'
const identityUrl = 'https://openidconnect.googleapis.com/v1/userinfo'

function emailAddress(value: string | undefined) {
  const address = value?.trim().toLowerCase() ?? ''
  return address.length <= 254 && /^[a-z0-9._+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(address) ? address : undefined
}

export function googleGroceryMail(env: Record<string, string>) {
  const clientId = env.GOOGLE_CALENDAR_CLIENT_ID?.trim()
  const clientSecret = env.GOOGLE_CALENDAR_CLIENT_SECRET?.trim()
  const sender = emailAddress(env.FAMILY_BOARD_GROCERY_EMAIL)
  const recipients = [...new Set([sender, ...(env.FAMILY_BOARD_GROCERY_RECIPIENTS ?? '').split(',').map(emailAddress)]
    .filter((address): address is string => address !== undefined))]
  const configured = Boolean(clientId && clientSecret && sender)
  const session = googleOAuthSession({ file: resolve('.env.google-gmail-oauth.local'), clientId, clientSecret,
    accountEmail: sender, defaultScope })
  const connected = () => configured && session.hasScope(defaultScope)

  async function finish(code: string, verifier: string, redirectUri: string) {
    try {
      const token = await session.exchange({
        code, grant_type: 'authorization_code', code_verifier: verifier, redirect_uri: redirectUri,
      })
      const granted = token.scope?.split(/\s+/) ?? []
      if (!granted.includes(defaultScope)) return 'gmail-permission'
      if (!token.refresh_token || !token.access_token) return 'gmail-error'
      const response = await fetch(identityUrl, {
        headers: { Authorization: 'Bearer ' + token.access_token }, signal: AbortSignal.timeout(10_000), redirect: 'error',
      })
      if (!response.ok) return 'gmail-error'
      const profile = await response.json() as { email?: unknown; email_verified?: unknown } | null
      if (profile?.email_verified !== true || typeof profile.email !== 'string' || profile.email.toLowerCase() !== sender) return 'gmail-account'
      session.save({ refreshToken: token.refresh_token, scopes: granted }, token)
      return 'gmail-connected'
    } catch { return 'gmail-error' }
  }

  return { configured, sender, recipients, connected, finish, fetch: session.fetch, scopes: 'openid email ' + defaultScope }
}

export type GroceryMailAccess = ReturnType<typeof googleGroceryMail>
