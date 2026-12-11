import {
  CandlestickSeries,
  ColorType,
  createChart,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp
} from 'lightweight-charts'
import type { Bar, ChartSpec, ChartStyle, DerivedLine } from '../../../shared/chart'
import { band, ema, mean, median, sma, vwap, type Series } from '../../../shared/indicators'
import type { DailyBars } from '../../../shared/market'

export interface Plot {
  label: string
  // Two lines for a band (upper, lower), one otherwise; aligned with ChartData.bars.
  lines: Series[]
}

export interface ChartData {
  bars: Bar[]
  // The close before the first bar, for the first bar's change.
  previousClose: number | null
  plots: Plot[]
  style: ChartStyle
  // The view is fitted to the data again only when this changes, so a refresh keeps the zoom.
  fitKey: string
}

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

function plotLines(line: DerivedLine, all: Bar[], closes: number[], start: number): Series[] {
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
      return [vwap(all.slice(start))]
    case 'mean':
    case 'median': {
      const level = visible.length ? (line.kind === 'mean' ? mean : median)(visible) : null
      return [visible.map(() => level)]
    }
  }
}

export function chartData(result: DailyBars, spec: ChartSpec, symbol: string): ChartData {
  const { bars: all, start } = result
  const closes = all.map((b) => b.close)
  const bars = all.slice(start)
  return {
    bars,
    previousClose: start > 0 ? all[start - 1].close : null,
    plots: spec.derived.map((line) => ({
      label: plotLabel(line),
      lines: plotLines(line, all, closes, start)
    })),
    style: spec.style,
    fitKey: `${symbol}|${spec.range}|${bars.length}`
  }
}

// Derived lines take the theme's series colours in order. A theme with fewer than six falls
// back to alternating the first two.
export const seriesVar = (index: number): string =>
  `var(--series-${index + 1}, var(--series-${(index % 2) + 1}))`

interface Tokens {
  surface: string
  text: string
  axis: string
  grid: string
  crosshair: string
  label: string
  border: string
  volume: string
  up: string
  down: string
  series: string[]
  fontFamily: string
  fontSize: number
}

const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!

// The chart library parses hex and rgb() itself; anything else a theme uses (oklch(),
// color-mix()) is resolved by the browser into rgba first.
function toRgba(value: string): string {
  if (!value || /^(#|rgba?\()/i.test(value)) return value
  probe.clearRect(0, 0, 1, 1)
  probe.fillStyle = value
  probe.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data
  return `rgba(${r}, ${g}, ${b}, ${+(a / 255).toFixed(3)})`
}

function readTokens(element: HTMLElement): Tokens {
  const css = getComputedStyle(element)
  const token = (name: string, fallback = ''): string =>
    toRgba(css.getPropertyValue(name).trim() || fallback)
  const series = [1, 2, 3, 4, 5, 6].map((n, i) =>
    token(`--series-${n}`, css.getPropertyValue(`--series-${(i % 2) + 1}`).trim())
  )
  return {
    surface: token('--surface-1'),
    text: token('--text-1'),
    axis: token('--axis-text'),
    grid: token('--grid-line'),
    crosshair: token('--crosshair'),
    label: token('--surface-3'),
    border: token('--border'),
    volume: token('--volume'),
    up: token('--up'),
    down: token('--down'),
    series,
    fontFamily: css.getPropertyValue('--font-num').trim() || 'monospace',
    // Axis labels a little smaller than body text, following the text-size preset.
    fontSize: Math.round(parseFloat(css.fontSize) * 0.85 * 2) / 2
  }
}

const time = (bar: Bar): UTCTimestamp => bar.time as UTCTimestamp

// Owns one Lightweight Charts instance: price in the top pane, volume in its own pane below.
export class ChartView {
  private readonly chart: IChartApi
  private readonly volume: ISeriesApi<'Histogram'>
  private price: ISeriesApi<'Candlestick'> | ISeriesApi<'Line'> | null = null
  private style: ChartStyle | null = null
  private lines: { series: ISeriesApi<'Line'>; plot: number }[] = []
  private tokens: Tokens
  private fitted = ''

  constructor(
    private readonly container: HTMLElement,
    onHover: (index: number | null) => void
  ) {
    this.tokens = readTokens(container)
    this.chart = createChart(container, {
      autoSize: true,
      // The attribution required by the licence is in Settings → Data instead.
      layout: { attributionLogo: false, panes: { enableResize: false } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.1, bottom: 0.05 } },
      timeScale: { borderVisible: false, rightOffset: 1, minBarSpacing: 1, fixLeftEdge: true },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { style: LineStyle.Dashed },
        horzLine: { style: LineStyle.Dashed }
      }
    })
    this.volume = this.chart.addSeries(
      HistogramSeries,
      { priceFormat: { type: 'volume' }, priceLineVisible: false, lastValueVisible: false },
      1
    )
    this.chart.panes()[1]?.setStretchFactor(0.22)
    this.chart.subscribeCrosshairMove((param) =>
      onHover(param.time === undefined ? null : (param.logical ?? null))
    )
    this.applyTheme()
  }

  applyTheme(): void {
    const t = (this.tokens = readTokens(this.container))
    this.chart.applyOptions({
      layout: {
        background: { type: ColorType.Solid, color: t.surface },
        textColor: t.axis,
        fontFamily: t.fontFamily,
        fontSize: t.fontSize,
        panes: { separatorColor: t.border, separatorHoverColor: t.border }
      },
      grid: { vertLines: { color: t.grid }, horzLines: { color: t.grid } },
      crosshair: {
        vertLine: { color: t.crosshair, labelBackgroundColor: t.label },
        horzLine: { color: t.crosshair, labelBackgroundColor: t.label }
      }
    })
    this.volume.applyOptions({ color: t.volume })
    this.colourSeries()
  }

  setData(data: ChartData): void {
    if (this.style !== data.style) {
      if (this.price) this.chart.removeSeries(this.price)
      this.price =
        data.style === 'candle'
          ? this.chart.addSeries(CandlestickSeries, { priceLineStyle: LineStyle.Dotted })
          : this.chart.addSeries(LineSeries, { lineWidth: 2, priceLineStyle: LineStyle.Dotted })
      this.style = data.style
    }
    if (this.style === 'candle') {
      ;(this.price as ISeriesApi<'Candlestick'>).setData(
        data.bars.map((b) => ({
          time: time(b),
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close
        }))
      )
    } else {
      ;(this.price as ISeriesApi<'Line'>).setData(
        data.bars.map((b) => ({ time: time(b), value: b.close }))
      )
    }
    this.volume.setData(data.bars.map((b) => ({ time: time(b), value: b.volume })))

    for (const line of this.lines) this.chart.removeSeries(line.series)
    this.lines = data.plots.flatMap((plot, index) =>
      plot.lines.map((values) => {
        const series = this.chart.addSeries(LineSeries, {
          lineWidth: plot.lines.length > 1 ? 1 : 2,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false
        })
        series.setData(
          values.flatMap((value, i) =>
            value === null ? [] : [{ time: time(data.bars[i]), value }]
          )
        )
        return { series, plot: index }
      })
    )
    this.colourSeries()

    if (this.fitted !== data.fitKey) {
      this.chart.timeScale().fitContent()
      this.fitted = data.fitKey
    }
  }

  destroy(): void {
    this.chart.remove()
  }

  private colourSeries(): void {
    const t = this.tokens
    if (this.style === 'candle') {
      // Up bodies are hollow: filled with the background, so direction never rests on colour.
      ;(this.price as ISeriesApi<'Candlestick'>).applyOptions({
        upColor: t.surface,
        borderUpColor: t.up,
        wickUpColor: t.up,
        downColor: t.down,
        borderDownColor: t.down,
        wickDownColor: t.down
      })
    } else {
      this.price?.applyOptions({ color: t.text })
    }
    for (const { series, plot } of this.lines) series.applyOptions({ color: t.series[plot % 6] })
  }
}
