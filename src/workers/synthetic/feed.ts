import {
  subscriptionKey,
  type CandlePeriod,
  type CandleUpdate,
  type Greeks,
  type LinkState,
  type MarketBatch,
  type Quote,
  type Subscription
} from '../../shared/broker'
import type { Bar } from '../../shared/chart'
import { easternParts, weekday } from '../../shared/market'
import type { FeedEvents, MarketFeed } from '../feed'

// A made-up market for development and capture mode, so panels can be seen working without a
// broker. Only used when the app is started with --synthetic-feed. Prices are random walks
// seeded by the symbol, so the same symbol draws the same history in every capture.

const PERIOD_MS: Record<CandlePeriod, number> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '30m': 1_800_000,
  '1h': 3_600_000,
  '1d': 86_400_000
}

const TICK_MS = 250
const MAX_BARS = 20_000
const OPEN_MINUTE = 9 * 60 + 30
const CLOSE_MINUTE = 16 * 60

// mulberry32: small, fast and good enough for made-up prices.
function generator(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

function hash(text: string): number {
  let h = 2_166_136_261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16_777_619)
  return h >>> 0
}

export const basePrice = (symbol: string): number => 20 + (hash(symbol) % 48_000) / 100

// Where a symbol's made-up quotes start, so made-up positions can be priced near them.
export const startPrice = (symbol: string): number =>
  parseOption(symbol) ? 1 + (hash(symbol) % 1500) / 100 : basePrice(symbol)

function inSession(ms: number, period: CandlePeriod): boolean {
  const { date, minute } = easternParts(ms)
  const day = weekday(date)
  if (day === 0 || day === 6) return false
  return period === '1d' || (minute >= OPEN_MINUTE && minute < CLOSE_MINUTE)
}

// Bar start times from `from` to `now` inside regular sessions, aligned to the period.
function barTimes(from: number, now: number, period: CandlePeriod): number[] {
  const step = PERIOD_MS[period]
  const times: number[] = []
  for (let t = Math.ceil(from / step) * step; t <= now && times.length < MAX_BARS; t += step) {
    if (inSession(t, period)) times.push(t)
  }
  return times
}

function walk(symbol: string, times: number[], period: CandlePeriod): Bar[] {
  const random = generator(hash(`${symbol}|${period}|${times[0] ?? 0}`))
  const volatility = period === '1d' ? 0.015 : 0.0015
  let price = basePrice(symbol)
  return times.map((t) => {
    const open = price
    const close = open * (1 + (random() - 0.5) * 2 * volatility)
    const high = Math.max(open, close) * (1 + random() * volatility)
    const low = Math.min(open, close) * (1 - random() * volatility)
    price = close
    return {
      time: t / 1000,
      open: round(open),
      high: round(high),
      low: round(low),
      close: round(close),
      volume: Math.round(1_000 + random() * 50_000)
    }
  })
}

const round = (n: number): number => Math.round(n * 100) / 100

// .SPY260116C600 → its underlying, call or put, and strike.
function parseOption(symbol: string): { underlying: string; call: boolean; strike: number } | null {
  const match = /^\.([A-Z]+)\d{6}([CP])(\d+(?:\.\d+)?)$/.exec(symbol)
  return match ? { underlying: match[1], call: match[2] === 'C', strike: Number(match[3]) } : null
}

interface Series {
  subscription: Extract<Subscription, { kind: 'candles' }>
  bars: Bar[]
}

export class SyntheticFeed implements MarketFeed {
  readonly state: LinkState = { state: 'connected' }
  private quotes = new Map<string, Quote>()
  private greeks = new Set<string>()
  private series = new Map<string, Series>()
  private random = generator(42)
  private pending: MarketBatch = { quotes: [], greeks: [], candles: [] }

  constructor(
    private readonly events: FeedEvents,
    private readonly now: () => number = Date.now
  ) {
    setInterval(() => this.tick(), TICK_MS).unref()
  }

  setSubscriptions(subscriptions: Subscription[]): void {
    const keys = new Set(subscriptions.map(subscriptionKey))
    for (const symbol of this.quotes.keys()) {
      if (!keys.has(`quote:${symbol}`)) this.quotes.delete(symbol)
    }
    for (const symbol of this.greeks) if (!keys.has(`greeks:${symbol}`)) this.greeks.delete(symbol)
    for (const key of this.series.keys()) if (!keys.has(key)) this.series.delete(key)

    for (const s of subscriptions) {
      if (s.kind === 'quote' && !this.quotes.has(s.symbol)) {
        this.quotes.set(s.symbol, this.firstQuote(s.symbol))
      } else if (s.kind === 'greeks') {
        this.greeks.add(s.symbol)
      } else if (s.kind === 'candles' && !this.series.has(subscriptionKey(s))) {
        const bars = walk(s.symbol, barTimes(s.from, this.now(), s.period), s.period)
        const key = subscriptionKey(s)
        this.series.set(key, { subscription: s, bars })
        this.pending.candles.push({ key, bars, snapshot: true, complete: true })
      }
    }
  }

  candles(key: string): CandleUpdate | null {
    const series = this.series.get(key)
    return series ? { key, bars: series.bars, snapshot: true, complete: true } : null
  }

  latest(keys: readonly string[]): MarketBatch {
    const now = this.now()
    return {
      quotes: keys.flatMap((key) => {
        const quote = key.startsWith('quote:') && this.quotes.get(key.slice(6))
        return quote ? [quote] : []
      }),
      greeks: keys.flatMap((key) =>
        key.startsWith('greeks:') && this.greeks.has(key.slice(7))
          ? [this.makeGreeks(key.slice(7), now)]
          : []
      ),
      candles: []
    }
  }

  sessionChanged(): void {
    // Always connected.
  }

  private firstQuote(symbol: string): Quote {
    const last = startPrice(symbol)
    return {
      symbol,
      bid: round(last - 0.01),
      ask: round(last + 0.01),
      bidSize: 100,
      askSize: 100,
      last,
      lastSize: 100,
      lastTime: this.now(),
      dayVolume: 1_000_000,
      dayOpen: last,
      dayHigh: last,
      dayLow: last,
      prevClose: round(last * 0.995),
      time: this.now()
    }
  }

  private tick(): void {
    const now = this.now()
    for (const [symbol, old] of this.quotes) {
      if (this.random() < 0.5) continue
      const last = round(old.last! * (1 + (this.random() - 0.5) * 0.002))
      const quote: Quote = {
        ...old,
        bid: round(last - 0.01),
        ask: round(last + 0.01),
        last,
        lastTime: now,
        dayVolume: old.dayVolume! + 100,
        dayHigh: Math.max(old.dayHigh!, last),
        dayLow: Math.min(old.dayLow!, last),
        time: now
      }
      this.quotes.set(symbol, quote)
      this.events.tick(quote)
      this.pending.quotes.push(quote)
    }
    for (const symbol of this.greeks) {
      if (this.random() < 0.8) continue
      this.pending.greeks.push(this.makeGreeks(symbol, now))
    }
    for (const [key, series] of this.series) {
      const update = this.advance(series, now)
      if (update.length)
        this.pending.candles.push({ key, bars: update, snapshot: false, complete: true })
    }
    const batch = this.pending
    if (batch.quotes.length || batch.greeks.length || batch.candles.length) {
      this.pending = { quotes: [], greeks: [], candles: [] }
      this.events.batch(batch)
    }
  }

  // Moves the last bar, or starts a new one when its period has passed, during the session.
  private advance(series: Series, now: number): Bar[] {
    const { period, symbol } = series.subscription
    if (!inSession(now, period) || period === '1d') return []
    const step = PERIOD_MS[period]
    const start = Math.floor(now / step) * step
    const last = series.bars.at(-1)
    const price = this.quotes.get(symbol)?.last ?? last?.close ?? basePrice(symbol)
    if (!last || last.time * 1000 < start) {
      const bar = {
        time: start / 1000,
        open: price,
        high: price,
        low: price,
        close: price,
        volume: 0
      }
      series.bars.push(bar)
      return [bar]
    }
    const bar = {
      ...last,
      high: Math.max(last.high, price),
      low: Math.min(last.low, price),
      close: price,
      volume: last.volume + 100
    }
    series.bars[series.bars.length - 1] = bar
    return [bar]
  }

  private makeGreeks(symbol: string, now: number): Greeks {
    const option = parseOption(symbol)
    const underlying = option ? basePrice(option.underlying) : 100
    const moneyness = option ? (underlying - option.strike) / underlying : 0
    const callDelta = 1 / (1 + Math.exp(-moneyness * 20))
    const delta = option?.call === false ? callDelta - 1 : callDelta
    return {
      symbol,
      price: this.quotes.get(symbol)?.last ?? null,
      volatility: round(0.2 + Math.abs(moneyness)),
      delta: round(delta * 100) / 100,
      gamma: round(callDelta * (1 - callDelta) * 10) / 100,
      theta: -round(0.02 + this.random() * 0.03),
      vega: round(0.1 + callDelta * (1 - callDelta)),
      rho: round(delta * 0.05),
      time: now
    }
  }
}
