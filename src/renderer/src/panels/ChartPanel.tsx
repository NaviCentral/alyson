import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject
} from 'react'
import { DEFAULT_CHART, type ChartSpec, type ChartStyle, type Range } from '../../../shared/chart'
import { PanelHeader } from '../layout/PanelHeader'
import { dispatch, useAppState, useWindow } from '../store'
import {
  ChartView,
  chartData,
  lookbackFor,
  plotLabel,
  seriesVar,
  type ChartData
} from './chartView'
import { formatPrice, formatSession, formatSigned, formatVolume, percentChange } from './format'
import { MarketEmpty } from './MarketEmpty'
import type { PanelProps } from './registry'
import { describeStatus, emptyMessage, useDailyBars } from './useDailyBars'
import './market.css'

const RANGE_BUTTONS: Range[] = ['1M', '3M', '6M', '1Y', '5Y']

interface Signal<T> {
  get(): T
  set(value: T): void
  subscribe(listener: () => void): () => void
}

function signal<T>(initial: T): Signal<T> {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set: (next) => {
      if (next === value) return
      value = next
      listeners.forEach((l) => l())
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
}

// The header shares one row with the tab strip, so as the panel narrows it drops, in order, the
// legend (the readout names the lines too), the style buttons and the change. Widths are in em.
const FOLDS = [72, 54, 44]

function useFold(element: RefObject<HTMLElement | null>): number {
  const textSize = useAppState((s) => s.textSize)
  const [fold, setFold] = useState(0)
  useLayoutEffect(() => {
    const el = element.current!
    const measure = (): void => {
      const em = el.clientWidth / parseFloat(getComputedStyle(el).fontSize)
      setFold(FOLDS.filter((width) => em < width).length)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    measure()
    return () => observer.disconnect()
  }, [element, textSize])
  return fold
}

function ChartCanvas({
  data,
  onHover
}: {
  data: ChartData | null
  onHover: (index: number | null) => void
}): React.JSX.Element {
  const container = useRef<HTMLDivElement>(null)
  const view = useRef<ChartView | null>(null)
  const latest = useRef(data)

  useEffect(() => {
    const element = container.current!
    let chart: ChartView | null = null
    let cancelled = false
    const observer = new MutationObserver(() => chart?.applyTheme())

    // Canvas text cannot wait for a web font, so the chart starts once the number font is in.
    const font = getComputedStyle(element).getPropertyValue('--font-num').trim() || 'monospace'
    document.fonts
      .load(`1em ${font}`)
      .catch(() => [])
      .then(() => {
        if (cancelled) return
        chart = view.current = new ChartView(element, onHover)
        if (latest.current) chart.setData(latest.current)
        // Theme and text size are attributes and properties on the root element.
        observer.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['data-theme', 'class', 'style']
        })
      })
    return () => {
      cancelled = true
      observer.disconnect()
      chart?.destroy()
      view.current = null
    }
  }, [onHover])

  useEffect(() => {
    latest.current = data
    if (data) view.current?.setData(data)
  }, [data])

  return <div className="chart-canvas" ref={container} />
}

function Readout({
  data,
  hover
}: {
  data: ChartData
  hover: Signal<number | null>
}): React.JSX.Element {
  const hovered = useSyncExternalStore(hover.subscribe, hover.get)
  const last = data.bars.length - 1
  const i = hovered !== null && hovered >= 0 && hovered <= last ? hovered : last
  const bar = data.bars[i]
  const before = i > 0 ? data.bars[i - 1].close : data.previousClose
  const change = before ? percentChange(bar.close, before) : null
  return (
    <div className="chart-readout num" aria-live="off">
      <span className="readout-date">{formatSession(bar.time)}</span>
      <span>
        <i>O</i>
        {formatPrice(bar.open)}
      </span>
      <span>
        <i>H</i>
        {formatPrice(bar.high)}
      </span>
      <span>
        <i>L</i>
        {formatPrice(bar.low)}
      </span>
      <span>
        <i>C</i>
        {formatPrice(bar.close)}
      </span>
      {change !== null && (
        <span className={`delta ${change >= 0 ? 'pos' : 'neg'}`}>{formatSigned(change)}%</span>
      )}
      <span>
        <i>Vol</i>
        {formatVolume(bar.volume)}
      </span>
      {data.plots.map((plot, p) => {
        const values = plot.lines.map((line) => line[i]).filter((v) => v !== null)
        return (
          <span key={p} className="readout-line" style={{ color: seriesVar(p) }}>
            <i>{plot.label}</i>
            {values.length ? values.map(formatPrice).join(' / ') : '–'}
          </span>
        )
      })}
    </div>
  )
}

function Legend({ spec }: { spec: ChartSpec }): React.JSX.Element {
  return (
    <div className="chart-legend">
      {spec.style === 'candle' && (
        <>
          <span>
            <i className="swatch candle up" />
            Up
          </span>
          <span>
            <i className="swatch candle down" />
            Down
          </span>
        </>
      )}
      {spec.derived.map((line, p) => (
        <span key={p}>
          <i className="swatch line" style={{ background: seriesVar(p) }} />
          {plotLabel(line)}
        </span>
      ))}
    </div>
  )
}

const STYLES: { style: ChartStyle; title: string; path: string }[] = [
  {
    style: 'candle',
    title: 'Candles',
    path: 'M6 3v3M6 13v4M4 6h4v7H4zM14 5v3M14 12v3M12 8h4v4h-4z'
  },
  { style: 'line', title: 'Line', path: 'M2.5 14.5l4.5-5 3.5 3 6.5-8' }
]

export function ChartPanel({ panel, layoutKey }: PanelProps): React.JSX.Element {
  const spec = panel.chart ?? DEFAULT_CHART
  const focused = useWindow().focusedSymbol
  const symbol = spec.symbol ?? focused
  const results = useDailyBars(symbol ? [symbol] : [], spec.range, lookbackFor(spec.derived), true)
  const result = symbol ? results[symbol] : undefined
  const data = useMemo(
    () => (result && symbol ? chartData(result, spec, symbol) : null),
    [result, spec, symbol]
  )
  const [hover] = useState(() => signal<number | null>(null))
  const root = useRef<HTMLDivElement>(null)
  const width = useFold(root)

  const update = (chart: Partial<ChartSpec>): void =>
    dispatch({ type: 'updateChart', key: layoutKey, panelId: panel.id, chart })

  const bars = result?.bars ?? []
  const last = bars.at(-1)
  const previous = bars.at(-2)
  const change =
    last && previous
      ? { points: last.close - previous.close, percent: percentChange(last.close, previous.close) }
      : null
  const status = result && describeStatus(result.status)
  const empty = !symbol || (result !== undefined && bars.length === 0)
  // A status chip takes the legend's room.
  const fold = width + (status && last ? 1 : 0)

  return (
    <div className="chart-panel" ref={root}>
      <PanelHeader
        sub={
          <span className="chart-quote">
            <strong>{symbol ?? 'No symbol'}</strong>
            {last && <span className="chart-last num">{formatPrice(last.close)}</span>}
            {change && fold < 3 && (
              <span className={`num delta ${change.points >= 0 ? 'pos' : 'neg'}`}>
                {formatSigned(change.points)} ({formatSigned(change.percent)}%)
              </span>
            )}
            {status && last && (
              <span className={`status-chip ${result?.status.state}`} title={status}>
                {status}
              </span>
            )}
          </span>
        }
      >
        <div className="chart-actions">
          {fold < 1 && <Legend spec={spec} />}
          {fold < 2 && (
            <nav className="seg chart-styles" aria-label="Chart style">
              {STYLES.map(({ style, title, path }) => (
                <button
                  key={style}
                  type="button"
                  title={title}
                  aria-pressed={spec.style === style}
                  onClick={() => update({ style })}
                >
                  <svg viewBox="0 0 20 20" aria-hidden="true">
                    <path d={path} />
                  </svg>
                </button>
              ))}
            </nav>
          )}
          <nav className="seg" aria-label="Range">
            {RANGE_BUTTONS.map((range) => (
              <button
                key={range}
                type="button"
                aria-pressed={spec.range === range}
                onClick={() => update({ range })}
              >
                {range}
              </button>
            ))}
          </nav>
        </div>
      </PanelHeader>
      <div className="chart-body">
        <ChartCanvas data={data} onHover={hover.set} />
        {data && data.bars.length > 0 && <Readout data={data} hover={hover} />}
        {empty && <MarketEmpty message={emptyMessage(symbol, result?.status)} />}
      </div>
    </div>
  )
}
