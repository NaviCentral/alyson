import { useEffect, useState } from 'react'
import type { Range } from '../../../shared/chart'
import type { BarsStatus, DailyBars, DailyBarsUpdate } from '../../../shared/market'

const listeners = new Set<(update: DailyBarsUpdate) => void>()
let subscribed = false

// One IPC listener per window however many panels watch, so Electron's listener limit is
// never reached.
function onDailyBars(listener: (update: DailyBarsUpdate) => void): () => void {
  if (!subscribed) {
    subscribed = true
    window.api.market.onDailyBars((update) => listeners.forEach((l) => l(update)))
  }
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const NONE: Record<string, DailyBars> = {}

// Daily bars for each symbol: from the cache at once, then again whenever a background fetch
// brings new ones. A symbol is missing from the result until its first answer arrives.
export function useDailyBars(
  symbols: readonly string[],
  range: Range,
  lookback = 0,
  urgent = false
): Record<string, DailyBars> {
  const symbolList = symbols.join(',')
  const key = `${symbolList}|${range}|${lookback}|${urgent}`
  const [state, setState] = useState({ key, data: NONE })

  useEffect(() => {
    let live = true
    const wanted = symbolList ? symbolList.split(',') : []
    const put = (symbol: string, next: (old?: DailyBars) => DailyBars | undefined): void =>
      setState((s) => {
        const data = s.key === key ? s.data : NONE
        const value = next(data[symbol])
        return value ? { key, data: { ...data, [symbol]: value } } : s
      })
    const load = (symbol: string): void => {
      window.api.market
        .dailyBars(symbol, range, { lookback, urgent })
        .then((result) => live && put(symbol, () => result))
        .catch(
          () =>
            live &&
            put(symbol, () => ({
              bars: [],
              start: 0,
              status: { state: 'error', message: 'Could not read the bar cache' }
            }))
        )
    }
    wanted.forEach(load)
    const off = onDailyBars((update) => {
      if (!live || !wanted.includes(update.symbol)) return
      if (update.status.state === 'fresh') load(update.symbol)
      else put(update.symbol, (old) => old && { ...old, status: update.status })
    })
    return () => {
      live = false
      off()
    }
  }, [key, symbolList, range, lookback, urgent])

  return state.key === key ? state.data : NONE
}

export function describeStatus(status: BarsStatus): string | null {
  switch (status.state) {
    case 'fresh':
      return null
    case 'queued':
      return 'Waiting for rate limit'
    case 'loading':
      return 'Loading from Massive'
    case 'no-key':
      return 'No Massive key'
    case 'error':
      return status.message
  }
}

export interface EmptyMessage {
  icon: 'key' | 'chart' | 'clock' | 'alert'
  title: string
  detail: string
  needsKey?: boolean
}

export const NO_KEY_MESSAGE: EmptyMessage = {
  icon: 'key',
  title: 'No Massive key',
  detail: 'Daily bars come from Massive. Add your API key in Settings → Data.',
  needsKey: true
}

export function emptyMessage(symbol: string | null, status: BarsStatus | undefined): EmptyMessage {
  if (!symbol) {
    return {
      icon: 'chart',
      title: 'No symbol',
      detail: 'Type a symbol in the command bar, or pick one from the watchlist.'
    }
  }
  switch (status?.state) {
    case undefined:
    case 'loading':
      return {
        icon: 'clock',
        title: `Loading ${symbol}`,
        detail: 'Fetching daily bars from Massive.'
      }
    case 'queued':
      return {
        icon: 'clock',
        title: 'Waiting for rate limit',
        detail: `${symbol} is next in line. The free Massive plan allows five requests a minute.`
      }
    case 'no-key':
      return NO_KEY_MESSAGE
    case 'error':
      return { icon: 'alert', title: `Could not load ${symbol}`, detail: status.message }
    case 'fresh':
      return {
        icon: 'chart',
        title: `No daily bars for ${symbol}`,
        detail: 'Massive has no history for it.'
      }
  }
}
