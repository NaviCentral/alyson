import { INTRADAY, type Range } from '../../../shared/chart'
import type { ChartSettings } from '../../../shared/editing'
import { panelsOf } from '../../../shared/fit'
import { PANEL_SPECS, type LayoutNode } from '../../../shared/layout'
import type { ModuleId } from '../../../shared/state'
import { plotLabel } from '../panels/chartData'

export const MODULE_NAMES: Record<ModuleId, string> = { trade: 'Trade', study: 'Study' }

// Which bars a range draws, for the builder's range buttons and the Library's summaries.
export function barsOf(range: Range, interval: ChartSettings['interval']): string {
  const intraday = interval === 'minute' ? INTRADAY[range] : undefined
  return intraday ? `${intraday.barMinutes}-minute bars` : 'daily bars'
}

// A chart's settings in one line: range, bars, style, then its lines.
export function describeChart(chart: ChartSettings): string {
  const across = chart.across ?? ['median']
  return [
    chart.range,
    barsOf(chart.range, chart.interval),
    chart.style === 'candle' ? 'candles' : 'line',
    ...(chart.grouping === 'session'
      ? [`sessions overlaid${across.length ? ` with the ${across.join(' and ')}` : ''}`]
      : chart.derived.map(plotLabel))
  ].join(' · ')
}

export function describeLayout(module: ModuleId, layout: LayoutNode): string {
  const titles = [...new Set(panelsOf(layout).map((p) => PANEL_SPECS[p.type].title))]
  return `${MODULE_NAMES[module]} · ${titles.join(', ')}`
}
