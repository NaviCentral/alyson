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

export interface ChartSpec {
  // null in a template: the chart follows the window's focused symbol.
  symbol: string | null
  range: Range
  interval: 'day' | 'minute'
  // 'session' draws each trading session over the others on one time-of-day axis.
  grouping: 'none' | 'session'
  style: ChartStyle
  derived: DerivedLine[]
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
  ]
}

export interface Bar {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}
