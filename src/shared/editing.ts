import {
  DEFAULT_CHART,
  chartChange,
  type ChartChange,
  type ChartSpec,
  type DerivedLine,
  type Range
} from './chart'
import { openChart } from './library'

// Editing Library items by hand: a macro's parameters in the Library panel, a chart's settings
// in the chart builder.

export type ChartSettings = Omit<ChartSpec, 'symbol'>

// Through chartChange, as a command or the chart header changes a chart, so the builder makes
// only charts they could have made: a range brings its interval, and an overlay keeps a range
// with several intraday sessions.
export const changeChart = (chart: ChartSettings, change: ChartChange): ChartSettings => ({
  ...chart,
  ...chartChange(change, { ...chart, symbol: null })
})

// Whether chartChange keeps `range` for an overlay rather than moving to one it can draw.
export const canOverlay = (range: Range): boolean =>
  chartChange({ overlay: true, range }).range === range

// The theme keeps only its first three series colours clear of the candles' up and down
// colours (theme/tokens.css), so a chart carries at most three derived lines.
export const MAX_LINES = 3

// A derived line as the builder's fields hold it, before it is checked.
export interface LineDraft {
  kind: DerivedLine['kind']
  length: string
  width: string
}

export const NEW_LINE: LineDraft = { kind: 'sma', length: '20', width: '2' }

export const lineDraft = (line: DerivedLine): LineDraft => ({
  kind: line.kind,
  length: 'length' in line ? String(line.length) : NEW_LINE.length,
  width: line.kind === 'band' ? String(line.width) : NEW_LINE.width
})

const drawable = (line: DerivedLine): boolean =>
  openChart({ ...DEFAULT_CHART, derived: [line] }) !== null

// The line a draft describes, or why it cannot be drawn. openChart judges, so the builder accepts
// exactly the lines a saved template may hold.
export function readLine(draft: LineDraft): DerivedLine | string {
  const length = Number(draft.length.trim() || NaN)
  switch (draft.kind) {
    case 'vwap':
    case 'median':
    case 'mean':
      return { kind: draft.kind }
    case 'sma':
    case 'ema': {
      const line = { kind: draft.kind, length }
      return drawable(line) ? line : 'A length is a whole number of bars, from 2 to 400'
    }
    case 'band': {
      if (!drawable({ kind: 'sma', length })) {
        return 'A length is a whole number of bars, from 2 to 400'
      }
      const line = { kind: draft.kind, length, width: Number(draft.width.trim() || NaN) }
      return drawable(line) ? line : 'A band is more than 0 and at most 5 deviations wide'
    }
  }
}

const PLACEHOLDER = /\$([1-9])/g

// A macro's steps once its parameter at `index` (from 0) is removed, with the later ones
// renumbered so each step keeps the values it had. A string if a step still uses it, since
// removing it would hand that step the next parameter's value.
export function removeParam(steps: readonly string[], index: number): string[] | string {
  const n = index + 1
  if (steps.some((step) => [...step.matchAll(PLACEHOLDER)].some((m) => Number(m[1]) === n))) {
    return `Take $${n} out of the steps first`
  }
  return steps.map((step) =>
    step.replace(PLACEHOLDER, (whole, digit: string) =>
      Number(digit) > n ? `$${Number(digit) - 1}` : whole
    )
  )
}
