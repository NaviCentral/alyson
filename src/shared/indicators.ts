import type { Bar } from './chart'
import { easternParts } from './market'

// Aligned with the input; null until enough values have been seen.
export type Series = (number | null)[]

export function mean(values: readonly number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length
}

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

export function sma(values: readonly number[], length: number): Series {
  let sum = 0
  return values.map((v, i) => {
    sum += v - (i >= length ? values[i - length] : 0)
    return i >= length - 1 ? sum / length : null
  })
}

// Seeded with the simple average of the first `length` values, the usual charting convention.
export function ema(values: readonly number[], length: number): Series {
  const k = 2 / (length + 1)
  const seed = sma(values, length)
  let previous: number | null = null
  return values.map((v, i) => {
    previous = previous === null ? seed[i] : v * k + previous * (1 - k)
    return previous
  })
}

// Mean plus or minus `width` population standard deviations over the last `length` values.
export function band(
  values: readonly number[],
  length: number,
  width: number
): { upper: Series; middle: Series; lower: Series } {
  const middle = sma(values, length)
  const spread = middle.map((m, i) => {
    if (m === null) return null
    const window = values.slice(i - length + 1, i + 1)
    return width * Math.sqrt(window.reduce((sum, v) => sum + (v - m) ** 2, 0) / length)
  })
  return {
    upper: middle.map((m, i) => (m === null ? null : m + spread[i]!)),
    middle,
    lower: middle.map((m, i) => (m === null ? null : m - spread[i]!))
  }
}

// Volume-weighted average of the typical price, anchored at the first bar.
export function vwap(bars: readonly Bar[]): Series {
  let value = 0
  let volume = 0
  return bars.map((b) => {
    value += ((b.high + b.low + b.close) / 3) * b.volume
    volume += b.volume
    return volume > 0 ? value / volume : null
  })
}

export interface ProfilePoint {
  // Minutes after midnight Eastern.
  minute: number
  value: number
  // How many sessions had a bar at this time.
  sessions: number
}

// For the overlaid-sessions chart: the mean or median across sessions at each time of day.
// Bars carry UTC seconds; sessions and times of day are Eastern, so daylight saving does not
// shift one session against another.
export function acrossSessions(
  bars: readonly Bar[],
  stat: 'mean' | 'median',
  pick: (bar: Bar) => number = (bar) => bar.close
): ProfilePoint[] {
  const byMinute = new Map<number, number[]>()
  for (const bar of bars) {
    const { minute } = easternParts(bar.time * 1000)
    const values = byMinute.get(minute) ?? []
    values.push(pick(bar))
    byMinute.set(minute, values)
  }
  const reduce = stat === 'mean' ? mean : median
  return [...byMinute.entries()]
    .sort(([a], [b]) => a - b)
    .map(([minute, values]) => ({ minute, value: reduce(values), sessions: values.length }))
}
