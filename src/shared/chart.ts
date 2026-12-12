import type { CandlePeriod } from './broker'

export const RANGES = ['1D', '5D', '1M', '3M', '6M', 'YTD', '1Y', '2Y', '5Y'] as const
export type Range = (typeof RANGES)[number]

export type ChartStyle = 'candle' | 'line'

export type DerivedLine =
  | { kind: 'sma'; length: number }
  | { kind: 'ema'; length: number }
  | { kind: 'vwap' }
  | { kind: 'median' }
  | { kind: 'mean' }
  | { kind: 'band'; length: number; width: number }

// Drawn across overlaid sessions: the median or mean of their closes at each time of day.
export type SessionLine = 'median' | 'mean'

export interface ChartSpec {
  // null in a template: the chart follows the window's focused symbol.
  symbol: string | null
  range: Range
  interval: 'day' | 'minute'
  // 'session' draws each trading session over the others on one time-of-day axis.
  grouping: 'none' | 'session'
  style: ChartStyle
  derived: DerivedLine[]
  // The lines across sessions when grouping is 'session'. Charts saved before it existed have
  // none set and draw the median.
  across?: SessionLine[]
}

export const DEFAULT_CHART: ChartSpec = {
  symbol: null,
  range: '6M',
  interval: 'day',
  grouping: 'none',
  style: 'candle',
  derived: [
    { kind: 'sma', length: 20 },
    { kind: 'sma', length: 50 }
  ],
  across: ['median']
}

export interface IntradayRange {
  sessions: number
  period: CandlePeriod
  barMinutes: number
}

// Ranges drawn from streamed bars rather than Massive's daily history.
export const INTRADAY: Partial<Record<Range, IntradayRange>> = {
  '1D': { sessions: 1, period: '1m', barMinutes: 1 },
  '5D': { sessions: 5, period: '5m', barMinutes: 5 }
}

// Minute bars only when the spec asks for them: charts saved with 5D before Phase 2 keep their
// daily bars.
export const intradayRange = (spec: ChartSpec): IntradayRange | null =>
  (spec.interval === 'minute' && INTRADAY[spec.range]) || null

// Overlaying needs more than one session of intraday bars.
const overlays = (range: Range | undefined): boolean =>
  range !== undefined && (INTRADAY[range]?.sessions ?? 0) > 1

export interface ChartChange {
  range?: Range
  style?: ChartStyle
  overlay?: boolean
  across?: readonly SessionLine[]
}

// A change asked for by a command or a header control, filled in so the spec stays consistent:
// a range brings its interval, and an overlay brings a range it can be drawn on. Naming a line
// across sessions asks for the overlay. `current` is the chart's spec when the caller knows it.
export function chartChange(change: ChartChange, current?: ChartSpec): Partial<ChartSpec> {
  const out: Partial<ChartSpec> = {}
  if (change.style) out.style = change.style
  if (change.across) out.across = [...change.across]
  let range = change.range
  const overlay = change.overlay ?? (change.across ? true : undefined)
  if (overlay) {
    out.grouping = 'session'
    const wanted = range ?? current?.range
    range = overlays(wanted) ? wanted : '5D'
  } else if (overlay === false) {
    out.grouping = 'none'
  }
  if (range) {
    out.range = range
    out.interval = INTRADAY[range] ? 'minute' : 'day'
    if (!overlays(range)) out.grouping = 'none'
  }
  return out
}

export interface Bar {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}
