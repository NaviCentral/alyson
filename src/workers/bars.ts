import type { DatabaseSync } from 'node:sqlite'
import type { Bar, Range } from '../shared/chart'
import {
  addDays,
  dateToTime,
  DEFAULT_WATCHLIST,
  easternParts,
  weekday,
  type BarsStatus,
  type DailyBars,
  type DailyBarsOptions,
  type DailyBarsUpdate
} from '../shared/market'
import { getSetting, setSetting, transaction } from './db'
import { NO_KEY, type Massive, type MassiveBar } from './massive'

const SOURCE = 'massive:daily'

// Stocks Basic serves two years of history (massive.com/stocks, checked 2026-12-11). A week's
// margin keeps the first request clear of the edge.
const HISTORY_DAYS = 2 * 365 - 7

// On Stocks Basic a session's bars can be requested from 8:15 p.m. Eastern that day; a request
// that includes it before then fails with 403 (Massive knowledge base, checked 2026-12-11).
// The extra quarter hour allows for late publication.
const PUBLISHED_MINUTE = 20 * 60 + 30

const RETRY_AFTER_MS = 5 * 60_000

const FRESH: BarsStatus = { state: 'fresh' }

// The latest session whose daily bar the plan serves at `now`. Weekends are skipped. Market
// holidays are not, so a holiday costs each symbol one request that returns nothing.
export function latestSession(now: number): string {
  const { date, minute } = easternParts(now)
  let day = minute >= PUBLISHED_MINUTE ? date : addDays(date, -1)
  while (weekday(day) === 0 || weekday(day) === 6) day = addDays(day, -1)
  return day
}

// What to ask Massive for, or null if the cache already holds the latest session, so a symbol
// is fetched at most once per session. The first fetch takes all the history the plan allows,
// because one request costs the same however long it is; later ones only the new sessions.
export function planFetch(
  fetchedAt: number | null,
  lastCached: string | null,
  now: number
): { from: string; to: string } | null {
  const to = latestSession(now)
  if (fetchedAt !== null && latestSession(fetchedAt) === to) return null
  const from =
    fetchedAt !== null && lastCached
      ? addDays(lastCached, 1)
      : addDays(easternParts(now).date, -HISTORY_DAYS)
  return from <= to ? { from, to } : null
}

// Massive stamps a daily bar with the start of its window: midnight Eastern on the bar's date
// until 2026-12-06, and from 2026-12-07 9:00 p.m. Eastern the evening before, when the
// overnight session opens. Twelve hours later is on the bar's own date under either rule.
export function sessionDate(t: number): string {
  return easternParts(t + 12 * 3_600_000).date
}

const SPANS: Record<Range, { months: number } | { sessions: number } | { ytd: true }> = {
  '1D': { sessions: 1 },
  '5D': { sessions: 5 },
  '1M': { months: 1 },
  '3M': { months: 3 },
  '6M': { months: 6 },
  YTD: { ytd: true },
  '1Y': { months: 12 },
  '2Y': { months: 24 },
  '5Y': { months: 60 }
}

interface Row {
  date: string
  open: number
  high: number
  low: number
  close: number
  volume: number
}

const COLUMNS = 'date, open, high, low, close, volume'

const toBar = (r: Row): Bar => ({
  time: dateToTime(r.date),
  open: r.open,
  high: r.high,
  low: r.low,
  close: r.close,
  volume: r.volume
})

function lastDate(db: DatabaseSync, symbol: string): string | null {
  const row = db
    .prepare('SELECT MAX(date) AS date FROM daily_bars WHERE symbol = ?')
    .get(symbol) as { date: string | null } | undefined
  return row?.date ?? null
}

function fetchedAt(db: DatabaseSync, symbol: string): number | null {
  const row = db
    .prepare('SELECT fetched_at FROM fetch_log WHERE source = ? AND key = ?')
    .get(SOURCE, symbol) as { fetched_at: string } | undefined
  return row ? Date.parse(row.fetched_at) : null
}

// A range ends at the latest cached session, so a weekend or a slow refresh still shows a full one.
function rangeFrom(db: DatabaseSync, symbol: string, range: Range, last: string): string {
  const span = SPANS[range]
  if ('ytd' in span) return `${last.slice(0, 4)}-01-01`
  if ('sessions' in span) {
    const row = db
      .prepare(
        'SELECT MIN(date) AS date FROM (SELECT date FROM daily_bars WHERE symbol = ? ORDER BY date DESC LIMIT ?)'
      )
      .get(symbol, span.sessions) as { date: string }
    return row.date
  }
  const d = new Date(`${last}T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() - span.months)
  return d.toISOString().slice(0, 10)
}

export function readBars(
  db: DatabaseSync,
  symbol: string,
  range: Range,
  lookback: number
): { bars: Bar[]; start: number } {
  const last = lastDate(db, symbol)
  if (!last) return { bars: [], start: 0 }
  const from = rangeFrom(db, symbol, range, last)
  const before = db
    .prepare(
      `SELECT ${COLUMNS} FROM daily_bars WHERE symbol = ? AND date < ? ORDER BY date DESC LIMIT ?`
    )
    .all(symbol, from, lookback) as unknown as Row[]
  const inside = db
    .prepare(`SELECT ${COLUMNS} FROM daily_bars WHERE symbol = ? AND date >= ? ORDER BY date`)
    .all(symbol, from) as unknown as Row[]
  return { bars: [...before.reverse(), ...inside].map(toBar), start: before.length }
}

export function saveFetch(
  db: DatabaseSync,
  symbol: string,
  bars: MassiveBar[],
  startedAt: number
): void {
  const insert = db.prepare(
    `INSERT INTO daily_bars (symbol, ${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(symbol, date) DO UPDATE SET open = excluded.open, high = excluded.high,
       low = excluded.low, close = excluded.close, volume = excluded.volume`
  )
  const log = db.prepare(
    `INSERT INTO fetch_log (source, key, fetched_at) VALUES (?, ?, ?)
     ON CONFLICT(source, key) DO UPDATE SET fetched_at = excluded.fetched_at`
  )
  transaction(db, () => {
    for (const b of bars) insert.run(symbol, sessionDate(b.t), b.o, b.h, b.l, b.c, b.v ?? 0)
    log.run(SOURCE, symbol, new Date(startedAt).toISOString())
  })
}

const WATCHLIST = 'watchlist:default'

export function getWatchlist(db: DatabaseSync): string[] {
  const saved = getSetting(db, WATCHLIST)
  if (Array.isArray(saved)) return saved as string[]
  setSetting(db, WATCHLIST, DEFAULT_WATCHLIST)
  return DEFAULT_WATCHLIST
}

// Answers from the cache at once and fetches in the background; `emit` reports each fetch's
// progress, and 'fresh' means the new bars are in the cache.
export class DailyBarsService {
  private pending = new Map<string, BarsStatus>()
  private failures = new Map<string, { status: BarsStatus; at: number }>()
  private waitingForKey = new Set<string>()

  constructor(
    private readonly db: () => DatabaseSync,
    private readonly massive: Massive,
    private readonly emit: (update: DailyBarsUpdate) => void,
    private readonly now: () => number = Date.now
  ) {}

  setKey(key: string | null): void {
    this.massive.setKey(key)
    this.failures.clear()
    if (!key) return
    const symbols = [...this.waitingForKey]
    this.waitingForKey.clear()
    for (const symbol of symbols) this.refresh(symbol, false)
  }

  get(symbol: string, range: Range, options: DailyBarsOptions = {}): DailyBars {
    const { bars, start } = readBars(this.db(), symbol, range, options.lookback ?? 0)
    return { bars, start, status: this.refresh(symbol, options.urgent ?? false) }
  }

  private refresh(symbol: string, urgent: boolean): BarsStatus {
    const pending = this.pending.get(symbol)
    if (pending) {
      if (urgent) this.massive.promote(symbol)
      return pending
    }
    const db = this.db()
    const plan = planFetch(fetchedAt(db, symbol), lastDate(db, symbol), this.now())
    if (!plan) return FRESH
    if (!this.massive.hasKey) {
      this.waitingForKey.add(symbol)
      return { state: 'no-key' }
    }
    const failure = this.failures.get(symbol)
    if (failure && this.now() - failure.at < RETRY_AFTER_MS) return failure.status

    const startedAt = this.now()
    this.pending.set(symbol, { state: 'queued' })
    this.massive
      .dailyBars(symbol, plan.from, plan.to, {
        urgent,
        onState: (state) => {
          this.pending.set(symbol, { state })
          this.emit({ symbol, status: { state } })
        }
      })
      .then((bars): BarsStatus => {
        saveFetch(this.db(), symbol, bars, startedAt)
        this.failures.delete(symbol)
        return FRESH
      })
      .catch((error: Error): BarsStatus => {
        if (error.message === NO_KEY) {
          this.waitingForKey.add(symbol)
          return { state: 'no-key' }
        }
        const status: BarsStatus = { state: 'error', message: error.message }
        this.failures.set(symbol, { status, at: this.now() })
        return status
      })
      .then((status) => {
        this.pending.delete(symbol)
        this.emit({ symbol, status })
      })
    return this.pending.get(symbol)!
  }
}
