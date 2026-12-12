import type { Bar, ChartSpec, ChartStyle, DerivedLine } from '../../../shared/chart'
import { band, ema, mean, median, sma, vwap, type Series } from '../../../shared/indicators'
import type { DailyBars } from '../../../shared/market'
import {
  acrossLines,
  overlaySessions,
  sessionClosed,
  sessionsOf,
  type AcrossLine,
  type Session
} from '../../../shared/sessions'

// What a chart draws, worked out from its bars and spec without touching the chart library.

export interface Plot {
  label: string
  // Two lines for a band (upper, lower), one otherwise; aligned with TimelineData.bars.
  lines: Series[]
}

interface Common {
  style: ChartStyle
  // The view is fitted to the data again only when this changes, so updates keep the zoom.
  fitKey: string
  // The latest close and the previous session's close, for the header until a quote arrives.
  last: number | null
  base: number | null
}

// Bars one after another: daily bars from Massive, or streamed intraday bars.
export interface TimelineData extends Common {
  kind: 'daily' | 'intraday'
  bars: Bar[]
  // The close before the first bar, for the first bar's change.
  previousClose: number | null
  plots: Plot[]
}

// Sessions drawn over each other on one time-of-day axis.
export interface OverlayData extends Common {
  kind: 'overlay'
  // Oldest first, with times on the overlay's axis.
  sessions: Session[]
  lines: AcrossLine[]
}

export type ChartData = TimelineData | OverlayData

export function plotLabel(line: DerivedLine): string {
  switch (line.kind) {
    case 'sma':
      return `MA ${line.length}`
    case 'ema':
      return `EMA ${line.length}`
    case 'band':
      return `Band ${line.length} ±${line.width}`
    case 'vwap':
      return 'VWAP'
    case 'mean':
      return 'Mean'
    case 'median':
      return 'Median'
  }
}

// Bars needed before the range for each line to be settled at its first bar. An exponential
// average never fully settles; three lengths brings the seed's weight under one percent.
export function lookbackFor(derived: readonly DerivedLine[]): number {
  return Math.max(
    0,
    ...derived.map((d) => (d.kind === 'ema' ? 3 * d.length : 'length' in d ? d.length : 0))
  )
}

// `anchors` are the runs of visible bars VWAP starts again at: the whole range for daily bars,
// each session for intraday ones.
function plotLines(line: DerivedLine, closes: number[], start: number, anchors: Bar[][]): Series[] {
  const visible = closes.slice(start)
  switch (line.kind) {
    case 'sma':
      return [sma(closes, line.length).slice(start)]
    case 'ema':
      return [ema(closes, line.length).slice(start)]
    case 'band': {
      const { upper, lower } = band(closes, line.length, line.width)
      return [upper.slice(start), lower.slice(start)]
    }
    case 'vwap':
      return [anchors.flatMap(vwap)]
    case 'mean':
    case 'median': {
      const level = visible.length ? (line.kind === 'mean' ? mean : median)(visible) : null
      return [visible.map(() => level)]
    }
  }
}

function timeline(
  kind: TimelineData['kind'],
  all: Bar[],
  start: number,
  anchors: Bar[][],
  base: number | null,
  spec: ChartSpec,
  fitKey: string
): TimelineData {
  const closes = all.map((b) => b.close)
  const bars = all.slice(start)
  return {
    kind,
    bars,
    previousClose: start > 0 ? all[start - 1].close : null,
    plots: spec.derived.map((line) => ({
      label: plotLabel(line),
      lines: plotLines(line, closes, start, anchors)
    })),
    style: spec.style,
    fitKey,
    last: bars.at(-1)?.close ?? null,
    base
  }
}

export function dailyData(result: DailyBars, spec: ChartSpec, symbol: string): TimelineData {
  const { bars: all, start } = result
  return timeline(
    'daily',
    all,
    start,
    [all.slice(start)],
    all.at(-2)?.close ?? null,
    spec,
    `${symbol}|${spec.range}|${all.length - start}`
  )
}

// The last `count` sessions in `bars`, with the sessions before them as lookback for lines. Lines
// across overlaid sessions leave out a session still trading at `now` (owner, 2026-12-11), so
// the median does not jump where today's bars end.
export function intradayData(
  bars: readonly Bar[],
  complete: boolean,
  count: number,
  spec: ChartSpec,
  symbol: string,
  now: number
): ChartData {
  const sessions = sessionsOf(bars)
  const shown = sessions.slice(-count)
  const base = sessions.at(-2)?.bars.at(-1)?.close ?? null
  // Not the bar count: a new bar each minute must not refit the view.
  const fitKey = [symbol, spec.range, spec.grouping, complete, shown[0]?.date].join('|')
  if (spec.grouping === 'session') {
    return {
      kind: 'overlay',
      sessions: overlaySessions(shown),
      lines: acrossLines(
        shown.filter((s) => sessionClosed(s.date, now)),
        spec.across ?? ['median']
      ),
      style: spec.style,
      fitKey,
      last: shown.at(-1)?.bars.at(-1)?.close ?? null,
      base
    }
  }
  const all = sessions.flatMap((s) => s.bars)
  const start = all.length - shown.reduce((n, s) => n + s.bars.length, 0)
  return timeline(
    'intraday',
    all,
    start,
    shown.map((s) => s.bars),
    base,
    spec,
    fitKey
  )
}

// The last index whose time is at or before `time`, or -1.
export function indexAt(bars: readonly { time: number }[], time: number): number {
  let low = 0
  let high = bars.length - 1
  while (low <= high) {
    const mid = (low + high) >> 1
    if (bars[mid].time <= time) low = mid + 1
    else high = mid - 1
  }
  return high
}

// More changed points than this and one setData is cheaper than updating them one by one.
const MAX_UPDATES = 8

const samePoint = (a: object, b: object): boolean => {
  for (const key in a) if (a[key as keyof typeof a] !== b[key as keyof typeof b]) return false
  return true
}

// The indexes of points that changed or were added since `before`, oldest first; null when the
// series has to be set afresh because a point was removed or moved, or too many changed.
export function changedPoints<T extends { time: number }>(
  before: readonly T[],
  after: readonly T[]
): number[] | null {
  if (after.length < before.length || after.length - before.length > MAX_UPDATES) return null
  const changed: number[] = []
  for (let i = 0; i < after.length; i++) {
    if (i < before.length) {
      if (before[i].time !== after[i].time) return null
      if (samePoint(before[i], after[i])) continue
    }
    if (changed.push(i) > MAX_UPDATES) return null
  }
  return changed
}

// Derived lines take the theme's series colours in order. A theme with fewer than six falls
// back to alternating the first two.
export const seriesVar = (index: number): string =>
  `var(--series-${index + 1}, var(--series-${(index % 2) + 1}))`

// The session `back` sessions before the latest takes the palette's colour and opacity at that
// place, so the latest is the strongest.
export const sessionSlot = (back: number): number => Math.min(back, 5) + 1

const zoned = (timeZone: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat =>
  new Intl.DateTimeFormat('en-US', { timeZone, ...options })

const CLOCK = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const
const EASTERN_CLOCK = zoned('America/New_York', CLOCK)
// Overlay times are Eastern times of day placed on a UTC day.
const OVERLAY_CLOCK = zoned('UTC', CLOCK)
const EASTERN_STAMP = zoned('America/New_York', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  ...CLOCK
})
const EASTERN_DAY = zoned('America/New_York', { day: 'numeric' })
const EASTERN_MONTH = zoned('America/New_York', { month: 'short' })
const EASTERN_YEAR = zoned('America/New_York', { year: 'numeric' })
const SESSION_DATE = zoned('UTC', { month: 'short', day: 'numeric' })
const SESSION_DAY = zoned('UTC', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric'
})

const ms = (seconds: number): number => seconds * 1000

// For the crosshair and readout: Eastern date and time for intraday bars, the time of day alone
// on the overlay.
export const formatIntradayTime = (time: number): string => EASTERN_STAMP.format(ms(time))
export const formatOverlayTime = (time: number): string => OVERLAY_CLOCK.format(ms(time))

// Time axis labels for intraday bars, in Eastern time whatever the computer's own zone.
export function formatIntradayTick(time: number, unit: 'year' | 'month' | 'day' | 'time'): string {
  switch (unit) {
    case 'year':
      return EASTERN_YEAR.format(ms(time))
    case 'month':
      return EASTERN_MONTH.format(ms(time))
    case 'day':
      return EASTERN_DAY.format(ms(time))
    case 'time':
      return EASTERN_CLOCK.format(ms(time))
  }
}

// A session's date, YYYY-MM-DD, short for the legend and readout and in full for a tooltip.
export const sessionLabel = (date: string): string => SESSION_DATE.format(Date.parse(date))
export const sessionTitle = (date: string): string => SESSION_DAY.format(Date.parse(date))
