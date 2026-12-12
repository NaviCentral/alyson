import type { Credentials, Environment } from '../../shared/broker'

// Tastytrade REST client: OAuth access tokens from a personal grant's refresh token, and GET
// requests with them. Checked against developer.tastytrade.com on 2026-12-11:
// docs/authentication/oauth2.md, reference/errors.md, docs/guides/rate-limits-and-backoff.md.

export const API_HOSTS: Record<Environment, string> = {
  production: 'https://api.tastyworks.com',
  sandbox: 'https://api.cert.tastyworks.com'
}

// Access tokens last 15 minutes. One is replaced this long before it runs out, so a request
// never leaves with a token that expires on the way.
const TOKEN_MARGIN_MS = 60_000
const TOKEN_LIFETIME_MS = 15 * 60_000

// Tastytrade publishes no request quotas and asks for exponential backoff with jitter on 429.
const ATTEMPTS = 4
const TIMEOUT_MS = 20_000

// 'rejected': the credentials were refused; trying again with them risks Tastytrade's
// hours-long block on an address after repeated failed logins. 'unavailable': the network or
// Tastytrade's servers, worth retrying. 'failed': this request is wrong or not allowed.
export type ErrorKind = 'rejected' | 'unavailable' | 'failed'

export class TastytradeError extends Error {
  constructor(
    message: string,
    readonly kind: ErrorKind,
    readonly status?: number
  ) {
    super(message)
  }
}

export interface ClientDeps {
  fetch: typeof fetch
  now(): number
  sleep(ms: number): Promise<void>
  random(): number
}

export const defaultDeps: ClientDeps = {
  fetch: (input, init) => fetch(input, init),
  now: Date.now,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  random: Math.random
}

type Query = Record<string, string | number | boolean | string[] | undefined>

function queryString(query: Query = {}): string {
  const params = new URLSearchParams()
  for (const [name, value] of Object.entries(query)) {
    if (value === undefined) continue
    // Tastytrade takes repeated array parameters as `name[]=a&name[]=b`.
    if (Array.isArray(value)) for (const v of value) params.append(`${name}[]`, v)
    else params.append(name, String(value))
  }
  const text = params.toString()
  return text ? `?${text}` : ''
}

// The expiry inside a JWT, without verifying it: only used to know when to ask for a new one.
function tokenExpiry(token: string): number | null {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'))
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null
  } catch {
    return null
  }
}

async function errorMessage(response: Response): Promise<string> {
  const text = await response.text().catch(() => '')
  try {
    const body = JSON.parse(text) as {
      error?: { message?: string; code?: string } | string
      error_description?: string
    }
    const error = body.error
    const message =
      typeof error === 'object' ? error?.message || error?.code : body.error_description || error
    if (message) return String(message).slice(0, 200)
  } catch {
    // Not JSON: fall through to the status line.
  }
  return `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}`
}

export class TastytradeClient {
  private token: { value: string; expires: number } | null = null
  private refreshing: Promise<string> | null = null
  // Account numbers seen so far, kept out of any error message.
  private readonly hidden = new Set<string>()

  constructor(
    private readonly credentials: Credentials,
    readonly environment: Environment,
    // `product/version`; Tastytrade refuses requests without one.
    private readonly userAgent: string,
    private readonly deps: ClientDeps = defaultDeps
  ) {
    this.hide(credentials.clientSecret)
    this.hide(credentials.refreshToken)
  }

  // Keeps a value such as an account number out of every error this client reports.
  hide(value: string): void {
    if (value) this.hidden.add(value)
  }

  redact(text: string): string {
    let result = text
    for (const value of this.hidden) result = result.split(value).join(`••••${value.slice(-4)}`)
    return result
  }

  // `data` from a GET, after signing in if needed.
  async get<T>(path: string, query?: Query): Promise<T> {
    const url = API_HOSTS[this.environment] + path + queryString(query)
    let renewed = false
    for (let attempt = 1; ; attempt++) {
      const token = await this.accessToken()
      const response = await this.send(url, {
        headers: {
          Authorization: `Bearer ${token}`,
          'User-Agent': this.userAgent,
          Accept: 'application/json'
        }
      })
      if (response.ok) return ((await response.json()) as { data: T }).data

      // A token can be refused before its stated expiry; get a new one, once.
      if (response.status === 401 && !renewed) {
        renewed = true
        this.token = null
        continue
      }
      if (this.retryable(response.status) && attempt < ATTEMPTS) {
        await this.backoff(attempt)
        continue
      }
      throw this.error(response, await errorMessage(response))
    }
  }

  // Valid for at least another minute. Concurrent callers share one refresh.
  accessToken(): Promise<string> {
    if (this.token && this.token.expires - TOKEN_MARGIN_MS > this.deps.now()) {
      return Promise.resolve(this.token.value)
    }
    this.refreshing ??= this.refresh().finally(() => {
      this.refreshing = null
    })
    return this.refreshing
  }

  private async refresh(): Promise<string> {
    for (let attempt = 1; ; attempt++) {
      const response = await this.send(`${API_HOSTS[this.environment]}/oauth/token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': this.userAgent,
          Accept: 'application/json'
        },
        body: JSON.stringify({
          grant_type: 'refresh_token',
          refresh_token: this.credentials.refreshToken,
          client_secret: this.credentials.clientSecret
        })
      })
      if (response.ok) {
        const body = (await response.json()) as { access_token?: string; expires_in?: number }
        const value = body.access_token
        if (!value) throw new TastytradeError('Tastytrade sent no access token', 'unavailable')
        this.hide(value)
        const issued = this.deps.now()
        const expires =
          (body.expires_in ? issued + body.expires_in * 1000 : null) ??
          tokenExpiry(value) ??
          issued + TOKEN_LIFETIME_MS
        this.token = { value, expires }
        return value
      }
      // Only a server-side failure or a rate limit is worth another try; any other refusal
      // means the secret or grant is wrong, revoked, or for the other environment.
      if (this.retryable(response.status) && attempt < ATTEMPTS) {
        await this.backoff(attempt)
        continue
      }
      const message = await errorMessage(response)
      if (this.retryable(response.status)) throw this.error(response, message)
      throw new TastytradeError(
        `Tastytrade did not accept the client secret and refresh token (${this.redact(message)})`,
        'rejected',
        response.status
      )
    }
  }

  private async send(url: string, init: RequestInit): Promise<Response> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.deps.fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
      } catch {
        if (attempt >= ATTEMPTS) {
          throw new TastytradeError('Could not reach Tastytrade', 'unavailable')
        }
        await this.backoff(attempt)
      }
    }
  }

  private retryable(status: number): boolean {
    return status === 429 || status >= 500
  }

  // About 1, 2 and 4 seconds, each stretched by up to half again so retries do not line up.
  private backoff(attempt: number): Promise<void> {
    return this.deps.sleep(1000 * 2 ** (attempt - 1) * (1 + this.deps.random() / 2))
  }

  private error(response: Response, message: string): TastytradeError {
    const kind: ErrorKind = this.retryable(response.status) ? 'unavailable' : 'failed'
    return new TastytradeError(`Tastytrade says: ${this.redact(message)}`, kind, response.status)
  }
}
