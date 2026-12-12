import type { Bar, Range } from './chart'

export const DEFAULT_WATCHLIST = [
  'SPY',
  'QQQ',
  'IWM',
  'AAPL',
  'MSFT',
  'NVDA',
  'AMZN',
  'GOOGL',
  'META',
  'TSLA'
]

export type BarsStatus =
  | { state: 'fresh' }
  | { state: 'queued' }
  | { state: 'loading' }
  | { state: 'no-key' }
  | { state: 'error'; message: string }

export interface DailyBarsOptions {
  // Bars before the range, so moving averages are already warmed up at its first bar.
  lookback?: number
  // Puts the fetch at the front of the queue: the chart the user is looking at.
  urgent?: boolean
}

export interface DailyBars {
  // Oldest first. A daily bar's `time` is its session date at 00:00 UTC, in seconds, so the
  // chart shows the session's own date whatever the computer's time zone.
  bars: Bar[]
  // Index of the first bar inside the range; the bars before it are lookback.
  start: number
  status: BarsStatus
}

export interface DailyBarsUpdate {
  symbol: string
  status: BarsStatus
}

export interface MassiveKeyStatus {
  set: boolean
  error?: string
}

export interface MarketApi {
  dailyBars(symbol: string, range: Range, options?: DailyBarsOptions): Promise<DailyBars>
  watchlist(): Promise<string[]>
  keyStatus(): Promise<MassiveKeyStatus>
  // null removes the key.
  setKey(key: string | null): Promise<MassiveKeyStatus>
  // A fetch changed state. On 'fresh', read the bars again; they are in the cache.
  onDailyBars(listener: (update: DailyBarsUpdate) => void): () => void
}

const DAY_MS = 86_400_000

export const dateToTime = (date: string): number => Date.parse(`${date}T00:00:00Z`) / 1000

export const timeToDate = (time: number): string => new Date(time * 1000).toISOString().slice(0, 10)

export const addDays = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)

// 0 is Sunday.
export const weekday = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay()

const eastern = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
})

const HOUR_MS = 3_600_000

// Eastern's offset from UTC for each UTC hour seen. US clocks change on the hour, so an hour has
// one offset, and charts that place thousands of bars ask Intl once an hour, not once a bar.
const offsets = new Map<number, number>()

// US market dates and times are Eastern, whatever the computer's own time zone.
export function easternParts(ms: number): { date: string; minute: number } {
  const hour = Math.floor(ms / HOUR_MS)
  let offset = offsets.get(hour)
  if (offset === undefined) {
    const p = Object.fromEntries(
      eastern.formatToParts(hour * HOUR_MS).map((part) => [part.type, part.value])
    )
    offset = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - hour * HOUR_MS
    if (offsets.size > 100_000) offsets.clear()
    offsets.set(hour, offset)
  }
  const wall = new Date(ms + offset)
  return {
    date: wall.toISOString().slice(0, 10),
    minute: wall.getUTCHours() * 60 + wall.getUTCMinutes()
  }
}
