// Massive (formerly Polygon.io) REST client. One queue for the whole app, paced to the plan's
// request limit, so a burst of requests waits its turn instead of failing.

const BASE_URL = 'https://api.massive.com'

// Stocks Basic allows 5 requests a minute (massive.com/stocks, checked 2026-12-11). Massive
// does not say whether the minute is fixed or rolling; a rolling window is safe for either.
export const BASIC_RATE = { requests: 5, perMs: 60_000 }

// Massive answers 429 if the key is also used elsewhere; wait out that many windows, then fail.
const RATE_LIMIT_ATTEMPTS = 5
const SERVER_ATTEMPTS = 4
const TIMEOUT_MS = 30_000

export const NO_KEY = 'No Massive key'

export class MassiveError extends Error {}

export interface MassiveBar {
  t: number
  o: number
  h: number
  l: number
  c: number
  v: number
}

interface AggregatesBody {
  results?: MassiveBar[]
  next_url?: string
}

export type JobState = 'queued' | 'loading'

interface Job {
  tag: string
  path: string
  state?: JobState
  onState(state: JobState): void
  resolve(bars: MassiveBar[]): void
  reject(error: Error): void
}

export interface MassiveDeps {
  fetch: typeof fetch
  now(): number
  sleep(ms: number): Promise<void>
}

const defaultDeps: MassiveDeps = {
  fetch: (input, init) => fetch(input, init),
  now: Date.now,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms))
}

export class Massive {
  private key: string | null = null
  private queue: Job[] = []
  private sent: number[] = []
  private running = false

  constructor(
    private readonly rate = BASIC_RATE,
    private readonly deps: MassiveDeps = defaultDeps
  ) {}

  get hasKey(): boolean {
    return this.key !== null
  }

  setKey(key: string | null): void {
    this.key = key || null
    if (!this.key) for (const job of this.queue.splice(0)) job.reject(new MassiveError(NO_KEY))
  }

  // Daily bars from `from` to `to` (YYYY-MM-DD, both inclusive), split-adjusted, oldest first.
  dailyBars(
    symbol: string,
    from: string,
    to: string,
    options: { urgent?: boolean; onState?: (state: JobState) => void } = {}
  ): Promise<MassiveBar[]> {
    const path = `/v2/aggs/ticker/${encodeURIComponent(symbol)}/range/1/day/${from}/${to}?adjusted=true&sort=asc&limit=50000`
    if (!this.key) return Promise.reject(new MassiveError(NO_KEY))
    return new Promise((resolve, reject) => {
      const job: Job = {
        tag: symbol,
        path,
        onState: options.onState ?? (() => {}),
        resolve,
        reject
      }
      if (options.urgent) this.queue.unshift(job)
      else this.queue.push(job)
      this.setState(job, 'queued')
      void this.run()
    })
  }

  // Moves a queued request to the front, for example when its symbol is charted.
  promote(tag: string): void {
    const index = this.queue.findIndex((job) => job.tag === tag)
    if (index > 0) this.queue.unshift(...this.queue.splice(index, 1))
  }

  private setState(job: Job, state: JobState): void {
    if (job.state === state) return
    job.state = state
    job.onState(state)
  }

  // A job leaves the queue only once a request can go, so an urgent one added meanwhile goes first.
  private async run(): Promise<void> {
    if (this.running) return
    this.running = true
    for (;;) {
      for (let wait = this.wait(); wait > 0 && this.queue.length; wait = this.wait()) {
        await this.deps.sleep(wait)
      }
      const job = this.queue.shift()
      if (!job) break
      try {
        job.resolve(await this.execute(job))
      } catch (error) {
        job.reject(error instanceof MassiveError ? error : new MassiveError(String(error)))
      }
    }
    this.running = false
  }

  // Milliseconds until the rate window has room for another request.
  private wait(): number {
    const now = this.deps.now()
    this.sent = this.sent.filter((at) => now - at < this.rate.perMs)
    return this.sent.length < this.rate.requests ? 0 : this.sent[0] + this.rate.perMs - now
  }

  private async execute(job: Job): Promise<MassiveBar[]> {
    const bars: MassiveBar[] = []
    let url: string | undefined = BASE_URL + job.path
    while (url) {
      const body = await this.request(url, job)
      bars.push(...(body.results ?? []))
      // The key travels in a header, so it is only ever sent to Massive's own host.
      url = body.next_url?.startsWith(`${BASE_URL}/`) ? body.next_url : undefined
    }
    return bars
  }

  private async slot(job: Job): Promise<void> {
    for (let wait = this.wait(); wait > 0; wait = this.wait()) {
      this.setState(job, 'queued')
      await this.deps.sleep(wait)
    }
    this.sent.push(this.deps.now())
    this.setState(job, 'loading')
  }

  private async request(url: string, job: Job): Promise<AggregatesBody> {
    for (let attempt = 1; ; attempt++) {
      if (!this.key) throw new MassiveError(NO_KEY)
      await this.slot(job)
      let response: Response
      try {
        response = await this.deps.fetch(url, {
          headers: { Authorization: `Bearer ${this.key}` },
          signal: AbortSignal.timeout(TIMEOUT_MS)
        })
      } catch {
        if (attempt < SERVER_ATTEMPTS) {
          await this.deps.sleep(1000 * 2 ** attempt)
          continue
        }
        throw new MassiveError('Could not reach Massive')
      }
      if (response.ok) return (await response.json()) as AggregatesBody

      const message = this.clean(await errorText(response))
      if (response.status === 429 && attempt < RATE_LIMIT_ATTEMPTS) {
        const now = this.deps.now()
        this.sent = Array(this.rate.requests).fill(now)
        this.setState(job, 'queued')
        continue
      }
      if (response.status >= 500 && attempt < SERVER_ATTEMPTS) {
        await this.deps.sleep(1000 * 2 ** attempt)
        continue
      }
      throw new MassiveError(`Massive says: ${message}`)
    }
  }

  // Massive's messages never contain the key, but an error must not leak it if one ever did.
  private clean(text: string): string {
    return this.key ? text.split(this.key).join('[key]') : text
  }
}

async function errorText(response: Response): Promise<string> {
  const text = await response.text().catch(() => '')
  try {
    const body = JSON.parse(text) as { message?: string; error?: string }
    if (body.message || body.error) return String(body.message || body.error).slice(0, 200)
  } catch {
    // Not JSON: fall through to the status line.
  }
  return `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}`
}
