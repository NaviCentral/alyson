import {
  CandlestickSeries,
  ColorType,
  createChart,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  TickMarkType,
  type CandlestickData,
  type HistogramData,
  type IChartApi,
  type ISeriesApi,
  type LineData,
  type UTCTimestamp
} from 'lightweight-charts'
import type { Bar } from '../../../shared/chart'
import type { Series } from '../../../shared/indicators'
import {
  changedPoints,
  formatIntradayTick,
  formatIntradayTime,
  formatOverlayTime,
  sessionSlot,
  type ChartData,
  type OverlayData,
  type TimelineData
} from './chartData'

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
  // The overlay's session k back is drawn in series[k] at sessionOpacity[k].
  sessionOpacity: number[]
  derived: string
  fontFamily: string
  fontSize: number
}

const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!

// The chart library parses hex and rgb() itself; anything else a theme uses (oklch(),
// color-mix()), and any colour drawn at an opacity, is resolved by the browser into rgba first.
function toRgba(value: string, opacity = 1): string {
  if (!value || (opacity === 1 && /^(#|rgba?\()/i.test(value))) return value
  probe.clearRect(0, 0, 1, 1)
  probe.globalAlpha = opacity
  probe.fillStyle = value
  probe.fillRect(0, 0, 1, 1)
  probe.globalAlpha = 1
  const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data
  return `rgba(${r}, ${g}, ${b}, ${+(a / 255).toFixed(3)})`
}

const SLOTS = [1, 2, 3, 4, 5, 6]

function readTokens(element: HTMLElement): Tokens {
  const css = getComputedStyle(element)
  const raw = (name: string): string => css.getPropertyValue(name).trim()
  const token = (name: string, fallback = ''): string => toRgba(raw(name) || fallback)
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
    series: SLOTS.map((n, i) => token(`--series-${n}`, raw(`--series-${(i % 2) + 1}`))),
    sessionOpacity: SLOTS.map((n) => parseFloat(raw(`--series-opacity-${n}`)) || 1),
    derived: token('--series-derived', raw('--text-1')),
    fontFamily: raw('--font-num') || 'monospace',
    // Axis labels a little smaller than body text, following the text-size preset.
    fontSize: Math.round(parseFloat(css.fontSize) * 0.85 * 2) / 2
  }
}

type Point = CandlestickData<UTCTimestamp> | LineData<UTCTimestamp> | HistogramData<UTCTimestamp>
type PriceSeries = ISeriesApi<'Candlestick'> | ISeriesApi<'Line'>

// One series the chart draws. A layer whose key and type are unchanged keeps its series and
// gets only the points that changed.
interface LayerSpec {
  key: string
  type: 'candle' | 'line'
  points: Point[]
  // Fixed when the series is made.
  options: Record<string, unknown>
  // Colours, applied again when the theme changes.
  paint: (t: Tokens) => Record<string, unknown>
}

interface Layer extends LayerSpec {
  series: PriceSeries
}

const at = (time: number): UTCTimestamp => time as UTCTimestamp
const candle = (b: Bar): CandlestickData<UTCTimestamp> => ({
  time: at(b.time),
  open: b.open,
  high: b.high,
  low: b.low,
  close: b.close
})
const close = (b: Bar): LineData<UTCTimestamp> => ({ time: at(b.time), value: b.close })
const linePoints = (values: Series, bars: Bar[]): LineData<UTCTimestamp>[] =>
  values.flatMap((value, i) => (value === null ? [] : [{ time: at(bars[i].time), value }]))

const QUIET = { priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }
const TRANSPARENT = 'rgba(0, 0, 0, 0)'

function timelineLayers(data: TimelineData): LayerSpec[] {
  const price: LayerSpec =
    data.style === 'candle'
      ? {
          key: 'price',
          type: 'candle',
          points: data.bars.map(candle),
          options: { priceLineStyle: LineStyle.Dotted },
          // Up bodies are hollow: filled with the background, so direction never rests on colour.
          paint: (t) => ({
            upColor: t.surface,
            borderUpColor: t.up,
            wickUpColor: t.up,
            downColor: t.down,
            borderDownColor: t.down,
            wickDownColor: t.down
          })
        }
      : {
          key: 'price',
          type: 'line',
          points: data.bars.map(close),
          options: { lineWidth: 2, priceLineStyle: LineStyle.Dotted },
          paint: (t) => ({ color: t.text })
        }
  const plots = data.plots.flatMap((plot, p) =>
    plot.lines.map((values, j): LayerSpec => ({
      key: `plot:${p}:${j}`,
      type: 'line',
      points: linePoints(values, data.bars),
      options: { ...QUIET, lineWidth: plot.lines.length > 1 ? 1 : 2 },
      paint: (t) => ({ color: t.series[p % 6] })
    }))
  )
  return [price, ...plots]
}

function overlayLayers(data: OverlayData): LayerSpec[] {
  // Oldest first, so the latest session is drawn on top.
  const sessions = data.sessions.map((session, i): LayerSpec => {
    const back = data.sessions.length - 1 - i
    const slot = sessionSlot(back) - 1
    const colour = (t: Tokens): string => toRgba(t.series[slot], t.sessionOpacity[slot])
    // Only the latest session marks its price on the scale; the others would crowd it.
    const latest = { priceLineVisible: back === 0, lastValueVisible: back === 0 }
    const key = `session:${session.date}:${back}`
    return data.style === 'candle'
      ? {
          key,
          type: 'candle',
          points: session.bars.map(candle),
          options: { ...latest, priceLineStyle: LineStyle.Dotted },
          // Not coloured by direction: up bodies hollow, down bodies filled.
          paint: (t) => {
            const c = colour(t)
            return {
              upColor: TRANSPARENT,
              borderUpColor: c,
              wickUpColor: c,
              downColor: c,
              borderDownColor: c,
              wickDownColor: c
            }
          }
        }
      : {
          key,
          type: 'line',
          points: session.bars.map(close),
          options: {
            ...latest,
            lineWidth: back === 0 ? 3 : 2,
            priceLineStyle: LineStyle.Dotted,
            crosshairMarkerVisible: back === 0
          },
          paint: (t) => ({ color: colour(t) })
        }
  })
  // Lines across sessions go on top, outlined in the background colour so they read clearly
  // over candles of any colour.
  const lines = data.lines.flatMap((line): LayerSpec[] => {
    const points = line.points.map((p) => ({ time: at(p.time), value: p.value }))
    return [
      {
        key: `halo:${line.kind}`,
        type: 'line',
        points,
        options: { ...QUIET, lineWidth: 4 },
        paint: (t) => ({ color: t.surface })
      },
      {
        key: `across:${line.kind}`,
        type: 'line',
        points,
        options: {
          ...QUIET,
          lineWidth: 2,
          lineStyle: line.kind === 'mean' ? LineStyle.Dashed : LineStyle.Solid
        },
        paint: (t) => ({ color: t.derived })
      }
    ]
  })
  return [...sessions, ...lines]
}

// Applies new points to a series: one by one where only a few changed, as a streamed bar does,
// otherwise all at once.
function sync(
  series: ISeriesApi<'Candlestick' | 'Line' | 'Histogram'>,
  before: Point[],
  after: Point[]
): void {
  const changed = changedPoints(before, after)
  if (changed === null) {
    series.setData(after as never[])
    return
  }
  for (const i of changed) series.update(after[i] as never, i < before.length - 1)
}

const TICK_UNIT = {
  [TickMarkType.Year]: 'year',
  [TickMarkType.Month]: 'month',
  [TickMarkType.DayOfMonth]: 'day',
  [TickMarkType.Time]: 'time',
  [TickMarkType.TimeWithSeconds]: 'time'
} as const

// Owns one Lightweight Charts instance: price in the top pane, volume in its own pane below.
export class ChartView {
  private readonly chart: IChartApi
  private readonly volume: ISeriesApi<'Histogram'>
  private volumePoints: Point[] = []
  private layers: Layer[] = []
  private shape = ''
  private kind: ChartData['kind'] | null = null
  private tokens: Tokens
  private fitted = ''

  constructor(
    private readonly container: HTMLElement,
    onHover: (time: number | null) => void
  ) {
    this.tokens = readTokens(container)
    this.chart = createChart(container, {
      autoSize: true,
      // The attribution required by the licence is in Settings → Data instead.
      layout: { attributionLogo: false, panes: { enableResize: false } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.1, bottom: 0.05 } },
      timeScale: {
        borderVisible: false,
        rightOffset: 1,
        minBarSpacing: 1,
        fixLeftEdge: true,
        // Intraday times are shown in Eastern time, whatever the computer's own zone.
        tickMarkFormatter: (time: unknown, type: TickMarkType) =>
          this.kind === 'intraday'
            ? formatIntradayTick(time as number, TICK_UNIT[type])
            : this.kind === 'overlay'
              ? formatOverlayTime(time as number)
              : null
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { style: LineStyle.Dashed },
        horzLine: { style: LineStyle.Dashed }
      }
    })
    // Replacing every price series must not take the price pane away with them.
    this.chart.panes()[0].setPreserveEmptyPane(true)
    this.volume = this.chart.addSeries(
      HistogramSeries,
      { priceFormat: { type: 'volume' }, priceLineVisible: false, lastValueVisible: false },
      1
    )
    this.chart.panes()[1]?.setStretchFactor(0.22)
    this.chart.subscribeCrosshairMove((param) =>
      onHover(param.time === undefined ? null : (param.time as number))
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
    for (const layer of this.layers) layer.series.applyOptions(layer.paint(t))
  }

  setData(data: ChartData): void {
    this.setKind(data.kind)
    const specs = data.kind === 'overlay' ? overlayLayers(data) : timelineLayers(data)
    const shape = specs.map((s) => `${s.key}:${s.type}`).join(',')
    if (shape === this.shape) {
      this.layers = this.layers.map((layer, i) => {
        sync(layer.series, layer.points, specs[i].points)
        return { ...layer, points: specs[i].points }
      })
    } else {
      for (const layer of this.layers) this.chart.removeSeries(layer.series)
      this.layers = specs.map((spec) => {
        const series = (
          spec.type === 'candle'
            ? this.chart.addSeries(CandlestickSeries, spec.options)
            : this.chart.addSeries(LineSeries, spec.options)
        ) as PriceSeries
        series.applyOptions(spec.paint(this.tokens))
        series.setData(spec.points as never[])
        return { ...spec, series }
      })
      this.shape = shape
    }

    // The overlay's times are on its own axis, so the volume pane is emptied and hidden.
    const volume =
      data.kind === 'overlay'
        ? []
        : data.bars.map((b): Point => ({ time: at(b.time), value: b.volume }))
    sync(this.volume, this.volumePoints, volume)
    this.volumePoints = volume

    if (this.fitted !== data.fitKey) {
      this.chart.timeScale().fitContent()
      this.fitted = data.fitKey
    }
  }

  destroy(): void {
    this.chart.remove()
  }

  private setKind(kind: ChartData['kind']): void {
    if (kind === this.kind) return
    this.kind = kind
    this.chart.applyOptions({
      timeScale: { timeVisible: kind !== 'daily' },
      localization: {
        timeFormatter:
          kind === 'intraday'
            ? (time: unknown) => formatIntradayTime(time as number)
            : kind === 'overlay'
              ? (time: unknown) => formatOverlayTime(time as number)
              : null
      }
    })
    this.chart.panes()[1]?.setVisible(kind !== 'overlay')
  }
}
