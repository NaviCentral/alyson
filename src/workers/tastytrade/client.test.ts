import { describe, expect, it } from 'vitest'
import { readAccounts, toAccounts } from './accounts'
import { TastytradeClient, TastytradeError, type ClientDeps } from './client'
import { TastytradeSession } from './session'

const CREDENTIALS = { clientSecret: 'secret-abcdef', refreshToken: 'refresh-123456' }

interface Call {
  url: string
  method: string
  headers: Record<string, string>
  body: Record<string, string> | null
  at: number
}

// A clock that moves on when the client sleeps, and a server that answers from a list.
function server(...responses: (() => Response)[]): { deps: ClientDeps; calls: Call[] } {
  let now = 1_000_000
  const calls: Call[] = []
  const deps: ClientDeps = {
    now: () => now,
    sleep: async (ms) => {
      now += ms
    },
    random: () => 0,
    fetch: async (url, init) => {
      calls.push({
        url: String(url),
        method: init?.method ?? 'GET',
        headers: init?.headers as Record<string, string>,
        body: init?.body ? JSON.parse(String(init.body)) : null,
        at: now
      })
      const next = responses.shift()
      if (!next) throw new Error('No response queued')
      return next()
    }
  }
  return { deps, calls }
}

const token =
  (value: string, expiresIn = 900) =>
  () =>
    Response.json({ access_token: value, token_type: 'Bearer', expires_in: expiresIn })
const data = (body: unknown) => () => Response.json({ data: body })
const status =
  (code: number, body: unknown = {}) =>
  () =>
    Response.json(body, { status: code })

const client = (deps: ClientDeps): TastytradeClient =>
  new TastytradeClient(CREDENTIALS, 'production', 'alyson/0.1.0', deps)

describe('Tastytrade client', () => {
  it('signs in with the refresh token and sends the access token with each request', async () => {
    const { deps, calls } = server(token('access-1'), data({ ok: 1 }))
    await expect(client(deps).get('/customers/me/accounts')).resolves.toEqual({ ok: 1 })
    expect(calls[0]).toMatchObject({
      url: 'https://api.tastyworks.com/oauth/token',
      method: 'POST',
      body: { grant_type: 'refresh_token', ...{ refresh_token: 'refresh-123456' } }
    })
    expect(calls[0].body?.client_secret).toBe('secret-abcdef')
    expect(calls[0].headers['User-Agent']).toBe('alyson/0.1.0')
    expect(calls[1].headers.Authorization).toBe('Bearer access-1')
    expect(calls[1].headers['User-Agent']).toBe('alyson/0.1.0')
  })

  it('reuses the access token until a minute before it expires', async () => {
    const { deps, calls } = server(token('access-1'), data(1), data(2), token('access-2'), data(3))
    const c = client(deps)
    await c.get('/a')
    await c.get('/b')
    await deps.sleep(14 * 60_000 + 1)
    await c.get('/c')
    expect(calls.map((call) => call.url.split('.com')[1])).toEqual([
      '/oauth/token',
      '/a',
      '/b',
      '/oauth/token',
      '/c'
    ])
  })

  it('shares one refresh between requests made together', async () => {
    const { deps, calls } = server(token('access-1'), data(1), data(2))
    const c = client(deps)
    await Promise.all([c.get('/a'), c.get('/b')])
    expect(calls.filter((call) => call.url.endsWith('/oauth/token'))).toHaveLength(1)
  })

  it('does not retry refused credentials, so it cannot trigger the login block', async () => {
    const { deps, calls } = server(status(401, { error: { message: 'invalid_credentials' } }))
    const error = await client(deps)
      .get('/a')
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(TastytradeError)
    expect(error).toMatchObject({ kind: 'rejected' })
    expect(calls).toHaveLength(1)
  })

  it('backs off and retries when rate limited or the server fails', async () => {
    const { deps, calls } = server(token('access-1'), status(429), status(503), data('done'))
    await expect(client(deps).get('/a')).resolves.toBe('done')
    expect(calls.map((c) => c.at - calls[0].at)).toEqual([0, 0, 1000, 3000])
  })

  it('gets a new token once when one is refused before its expiry', async () => {
    const { deps, calls } = server(token('old'), status(401), token('new'), data('ok'))
    await expect(client(deps).get('/a')).resolves.toBe('ok')
    expect(calls[3].headers.Authorization).toBe('Bearer new')
  })

  it('keeps account numbers and credentials out of error messages', async () => {
    const { deps } = server(
      token('access-1'),
      data({ items: [{ account: { 'account-number': '5WT12345', nickname: 'Main' } }] }),
      status(404, { error: { message: 'Account 5WT12345 has no record for secret-abcdef' } })
    )
    const c = client(deps)
    await readAccounts(c)
    const error = (await c.get('/accounts/5WT12345/positions').catch((e: unknown) => e)) as Error
    expect(error.message).not.toContain('5WT12345')
    expect(error.message).not.toContain('secret-abcdef')
    expect(error.message).toContain('••••2345')
  })
})

describe('Tastytrade accounts', () => {
  it('maps open accounts and leaves closed ones out', () => {
    expect(
      toAccounts([
        {
          account: {
            'account-number': '5WT00001',
            nickname: 'Swing',
            'account-type-name': 'Individual',
            'margin-or-cash': 'Margin',
            'is-closed': false
          },
          'authority-level': 'owner'
        },
        {
          account: {
            'account-number': '5WT00002',
            nickname: '',
            'account-type-name': 'Roth IRA',
            'margin-or-cash': 'Cash'
          }
        },
        { account: { 'account-number': '5WT00003', 'is-closed': true } }
      ])
    ).toEqual([
      { number: '5WT00001', name: 'Swing', suffix: '0001', type: 'Individual', margin: true },
      { number: '5WT00002', name: 'Roth IRA', suffix: '0002', type: 'Roth IRA', margin: false }
    ])
  })
})

describe('Tastytrade session', () => {
  it('stops at refused credentials and waits for new ones', async () => {
    const { deps, calls } = server(status(400, { error: 'invalid_grant' }))
    const states: string[] = []
    const session = new TastytradeSession(
      'production',
      'alyson/0.1.0',
      () => states.push(session.state.state),
      deps
    )
    session.connect(CREDENTIALS)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(states).toEqual(['connecting', 'rejected'])
    expect(calls).toHaveLength(1)
    await expect(session.run(async () => 1)).rejects.toThrow('Not connected')
  })
})
