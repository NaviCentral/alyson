import { useEffect, useMemo, useReducer } from 'react'
import {
  subscriptionKey,
  type CandlePeriod,
  type CandleUpdate,
  type Greeks,
  type MarketBatch,
  type Quote,
  type Subscription
} from '../../../shared/broker'
import type { Bar } from '../../../shared/chart'

// The window's streamed market data. Panels ask for what they show through the hooks below;
// the window sends its whole set of subscriptions in one message, so many panels watching one
// symbol cost the stream one subscription, and a closed panel's symbols are dropped.

const held = new Map<string, { subscription: Subscription; count: number }>()
const listeners = new Map<string, Set<() => void>>()
const quotes = new Map<string, Quote>()
const greeks = new Map<string, Greeks>()

interface CandleSeries {
  byTime: Map<number, Bar>
  sorted: Bar[] | null
  complete: boolean
}
const candles = new Map<string, CandleSeries>()

let sendQueued = false
function send(): void {
  if (sendQueued) return
  sendQueued = true
  // Panels mounting and unmounting in one render settle into one message.
  queueMicrotask(() => {
    sendQueued = false
    window.api.broker.subscribe([...held.values()].map((h) => h.subscription))
  })
}

function notify(key: string): void {
  listeners.get(key)?.forEach((l) => l())
}

function mergeCandles(update: CandleUpdate): void {
  let series = candles.get(update.key)
  if (!series) return
  if (update.snapshot) series = { byTime: new Map(), sorted: null, complete: false }
  for (const bar of update.bars) series.byTime.set(bar.time, bar)
  series.sorted = null
  series.complete = update.complete
  candles.set(update.key, series)
  notify(update.key)
}

let receiving = false
function receive(): void {
  if (receiving) return
  receiving = true
  window.api.broker.onMarket((batch: MarketBatch) => {
    for (const quote of batch.quotes) {
      quotes.set(quote.symbol, quote)
      notify(`quote:${quote.symbol}`)
    }
    for (const g of batch.greeks) {
      greeks.set(g.symbol, g)
      notify(`greeks:${g.symbol}`)
    }
    batch.candles.forEach(mergeCandles)
  })
}

// Keys to ask the broker process for what it already holds: a subscription another window runs,
// or one this window ran before it reloaded, may not change again for hours after the close.
const unseen = new Set<string>()
let latestQueued = false
function fetchLatest(key: string): void {
  unseen.add(key)
  if (latestQueued) return
  latestQueued = true
  queueMicrotask(() => {
    latestQueued = false
    const keys = [...unseen]
    unseen.clear()
    window.api.broker
      .latest(keys)
      .then((batch) => {
        // Anything streamed in the meantime is newer and stays.
        for (const quote of batch.quotes) {
          if ((quotes.get(quote.symbol)?.time ?? -1) >= quote.time) continue
          quotes.set(quote.symbol, quote)
          notify(`quote:${quote.symbol}`)
        }
        for (const g of batch.greeks) {
          if ((greeks.get(g.symbol)?.time ?? -1) >= g.time) continue
          greeks.set(g.symbol, g)
          notify(`greeks:${g.symbol}`)
        }
      })
      .catch(() => {})
  })
}

function retain(subscription: Subscription): void {
  receive()
  const key = subscriptionKey(subscription)
  const entry = held.get(key)
  if (entry) {
    entry.count++
    return
  }
  held.set(key, { subscription, count: 1 })
  send()
  if (subscription.kind !== 'candles') fetchLatest(key)
  if (subscription.kind === 'candles') {
    candles.set(key, { byTime: new Map(), sorted: null, complete: false })
    // Another window may already run this subscription; take what it holds so far. Bars that
    // have arrived since are newer, so they are kept.
    window.api.broker
      .candles(key)
      .then((existing) => {
        const series = candles.get(key)
        if (!existing || !series) return
        for (const bar of existing.bars)
          if (!series.byTime.has(bar.time)) series.byTime.set(bar.time, bar)
        series.sorted = null
        series.complete ||= existing.complete
        notify(key)
      })
      .catch(() => {})
  }
}

function release(subscription: Subscription): void {
  const key = subscriptionKey(subscription)
  const entry = held.get(key)
  if (!entry || --entry.count > 0) return
  held.delete(key)
  if (subscription.kind === 'candles') candles.delete(key)
  send()
}

function listen(key: string, listener: () => void): () => void {
  let set = listeners.get(key)
  if (!set) listeners.set(key, (set = new Set()))
  set.add(listener)
  return () => set.delete(listener)
}

// Holds the subscriptions while the component is mounted; the returned number changes whenever
// data for any of them arrives. The list must keep its identity between renders (the hooks
// below memoise it), or every render drops and re-adds it.
function useSubscriptions(subscriptions: readonly Subscription[]): number {
  const [version, bump] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    subscriptions.forEach(retain)
    const offs = subscriptions.map((s) => listen(subscriptionKey(s), bump))
    return () => {
      offs.forEach((off) => off())
      subscriptions.forEach(release)
    }
  }, [subscriptions])
  return version
}

// The latest quote for each symbol, missing until the first one arrives.
export function useQuotes(symbols: readonly string[]): Record<string, Quote | undefined> {
  const list = symbols.join(',')
  const subscriptions = useMemo(
    () => (list ? list.split(',') : []).map((symbol): Subscription => ({ kind: 'quote', symbol })),
    [list]
  )
  const version = useSubscriptions(subscriptions)
  return useMemo(() => {
    void version
    return Object.fromEntries(subscriptions.map((s) => [s.symbol, quotes.get(s.symbol)]))
  }, [subscriptions, version])
}

// Greeks for option streamer symbols, missing until the first ones arrive.
export function useGreeks(symbols: readonly string[]): Record<string, Greeks | undefined> {
  const list = symbols.join(',')
  const subscriptions = useMemo(
    () => (list ? list.split(',') : []).map((symbol): Subscription => ({ kind: 'greeks', symbol })),
    [list]
  )
  const version = useSubscriptions(subscriptions)
  return useMemo(() => {
    void version
    return Object.fromEntries(subscriptions.map((s) => [s.symbol, greeks.get(s.symbol)]))
  }, [subscriptions, version])
}

export interface CandleRequest {
  symbol: string
  period: CandlePeriod
  // Milliseconds since the epoch. Keep it stable between renders (a session's open, not
  // Date.now()), or every render starts a new subscription.
  from: number
}

// Bars from `from` up to now, oldest first, kept up to date. `complete` turns true once the
// history has arrived.
export function useCandles(request: CandleRequest | null): { bars: Bar[]; complete: boolean } {
  const subscriptions = useMemo(
    (): Subscription[] => (request ? [{ kind: 'candles', ...request }] : []),
    // The request's fields, not its identity, decide the subscription.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [request?.symbol, request?.period, request?.from]
  )
  const version = useSubscriptions(subscriptions)
  return useMemo(() => {
    void version
    const series = subscriptions[0] && candles.get(subscriptionKey(subscriptions[0]))
    if (!series) return { bars: [], complete: false }
    series.sorted ??= [...series.byTime.values()].sort((a, b) => a.time - b.time)
    return { bars: series.sorted, complete: series.complete }
  }, [subscriptions, version])
}
