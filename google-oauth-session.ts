import { readFileSync, renameSync, writeFileSync } from 'node:fs'

type Token = { access_token?: string; expires_in?: number; refresh_token?: string; scope?: string; error?: string }
type Grant = { refreshToken: string; scopes: string[] }
type Options = { file: string; clientId?: string; clientSecret?: string; calendarId?: string; accountEmail?: string; defaultScope: string }

export function googleOAuthSession({ file, clientId, clientSecret, calendarId, accountEmail, defaultScope }: Options) {
  let grant: Grant | undefined
  let access: { value: string; until: number } | undefined
  let pending: Promise<string> | undefined
  if (clientId && clientSecret) {
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8'))
      if (saved.clientId === clientId && saved.calendarId === calendarId && saved.accountEmail === accountEmail && typeof saved.refreshToken === 'string') {
        grant = { refreshToken: saved.refreshToken,
          scopes: Array.isArray(saved.scopes) ? saved.scopes.filter((entry: unknown) => typeof entry === 'string') : [defaultScope] }
      }
    } catch { /* A first-time connection has no saved grant. */ }
  }

  async function exchange(params: Record<string, string>) {
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', body: new URLSearchParams({ ...params, client_id: clientId ?? '', client_secret: clientSecret ?? '' }),
      signal: AbortSignal.timeout(10_000), redirect: 'error',
    })
    const token = await response.json() as Token
    if (!response.ok || !token.access_token) {
      if (params.grant_type === 'refresh_token' && token.error === 'invalid_grant' && grant?.refreshToken === params.refresh_token) {
        grant = undefined
        access = undefined
      }
      throw new Error('Google authorization failed')
    }
    return token
  }

  function cache(token: Token) {
    const value = token.access_token!
    access = { value, until: Date.now() + (token.expires_in ?? 3600) * 1000 - 60_000 }
    return value
  }

  function accessToken(): Promise<string> {
    if (access && Date.now() < access.until) return Promise.resolve(access.value)
    if (!grant) return Promise.reject(new Error('Google is disconnected'))
    if (!pending) {
      const current = grant
      const refresh: Promise<string> = exchange({ grant_type: 'refresh_token', refresh_token: current.refreshToken }).then(token => {
        if (pending !== refresh || grant !== current) return accessToken()
        if (token.scope) current.scopes = token.scope.split(/\s+/)
        return cache(token)
      }).finally(() => { if (pending === refresh) pending = undefined })
      pending = refresh
    }
    return pending
  }

  async function authorizedFetch(url: string, init?: RequestInit) {
    const bearer = await accessToken()
    const options = { ...init, signal: init?.signal ?? AbortSignal.timeout(10_000), redirect: 'error' as const,
      headers: { ...init?.headers, Authorization: 'Bearer ' + bearer } }
    const response = await fetch(url, options)
    if (response.status === 401) {
      await response.body?.cancel()
      if (access?.value === bearer) access = undefined
      return fetch(url, { ...options, headers: { ...options.headers, Authorization: 'Bearer ' + await accessToken() } })
    }
    return response
  }

  function save(next: Grant, token?: Token) {
    const temp = file + '.tmp'
    writeFileSync(temp, JSON.stringify({ clientId, calendarId, accountEmail, ...next }), { mode: 0o600 })
    renameSync(temp, file)
    grant = { refreshToken: next.refreshToken, scopes: [...next.scopes] }
    pending = undefined
    access = undefined
    if (token) cache(token)
  }

  return { exchange, fetch: authorizedFetch, save, current: () => grant,
    connected: () => Boolean(grant), hasScope: (scope: string) => Boolean(grant?.scopes.includes(scope)) }
}
