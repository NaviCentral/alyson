import { CANDLE_PERIODS, subscriptionKey, type Subscription } from '../shared/broker'

// Stock and ETF tickers, index and futures symbols, and option streamer symbols such as
// .SPY230731C393. Anything else from a window is dropped.
const SYMBOL = /^[A-Z.$/][A-Z0-9./:$-]{0,31}$/

const MAX_PER_SOURCE = 5000
const MAX_CANDLES_PER_SOURCE = 20
// Candle history is asked for from a start time; nothing before this is useful to any chart.
const MAX_HISTORY_MS = 3 * 365 * 86_400_000

// A window's subscriptions as sent over IPC, checked and capped.
export function cleanSubscriptions(input: unknown, now: number): Subscription[] {
  if (!Array.isArray(input)) return []
  const result: Subscription[] = []
  let candles = 0
  for (const item of input.slice(0, MAX_PER_SOURCE)) {
    if (typeof item !== 'object' || item === null) continue
    const { kind, symbol } = item as Record<string, unknown>
    if (typeof symbol !== 'string' || !SYMBOL.test(symbol)) continue
    if (kind === 'quote' || kind === 'greeks') {
      result.push({ kind, symbol })
    } else if (kind === 'candles' && candles < MAX_CANDLES_PER_SOURCE) {
      const { period, from } = item as Record<string, unknown>
      if (!CANDLE_PERIODS.includes(period as (typeof CANDLE_PERIODS)[number])) continue
      if (typeof from !== 'number' || !Number.isFinite(from)) continue
      if (from > now || from < now - MAX_HISTORY_MS) continue
      result.push({
        kind,
        symbol,
        period: period as (typeof CANDLE_PERIODS)[number],
        from: Math.floor(from)
      })
      candles++
    }
  }
  return result
}

// Subscriptions from several sources (each window, the alert engine), merged into one set so
// two windows watching one symbol cost the stream one subscription.
export class SubscriptionSet {
  private readonly sources = new Map<string, Map<string, Subscription>>()
  private key = ''

  // Replaces a source's subscriptions. True if the merged set changed.
  set(source: string, subscriptions: readonly Subscription[]): boolean {
    if (subscriptions.length) {
      this.sources.set(source, new Map(subscriptions.map((s) => [subscriptionKey(s), s])))
    } else {
      this.sources.delete(source)
    }
    return this.changed()
  }

  remove(source: string): boolean {
    this.sources.delete(source)
    return this.changed()
  }

  union(): Subscription[] {
    const all = new Map<string, Subscription>()
    for (const source of this.sources.values()) for (const [key, s] of source) all.set(key, s)
    return [...all.values()]
  }

  private changed(): boolean {
    const key = this.union().map(subscriptionKey).sort().join('|')
    if (key === this.key) return false
    this.key = key
    return true
  }
}
