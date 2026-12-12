import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type RefObject
} from 'react'
import type { LinkState } from '../../../shared/broker'
import {
  DEFAULT_CHART,
  chartChange,
  intradayRange,
  type ChartChange,
  type ChartSpec,
  type ChartStyle,
  type Range,
  type SessionLine
} from '../../../shared/chart'
import { easternParts } from '../../../shared/market'
import { closesIn, sessionPrice } from '../../../shared/quotes'
import { lookbackSessions, sessionsStart } from '../../../shared/sessions'
import { useCandles, useQuotes } from '../broker/market'
import { describeLink, useBrokerStatus } from '../broker/status'
import { PanelHeader } from '../layout/PanelHeader'
import { useSessionNow } from '../shell/market'
import { dispatch, useAppState, useWindow } from '../store'
import {
  dailyData,
  formatIntradayTime,
  formatOverlayTime,
  indexAt,
  intradayData,
  lookbackFor,
  plotLabel,
  seriesVar,
  sessionLabel,
  sessionSlot,
  sessionTitle,
  type ChartData,
  type OverlayData,
  type TimelineData
} from './chartData'
import { ChartView } from './chartView'
import {
  describeTrade,
  formatPrice,
  formatSession,
  formatSigned,
  formatVolume,
  percentChange
} from './format'
import { MarketEmpty } from './MarketEmpty'
import type { PanelProps } from './registry'
import { SessionTag } from './SessionTag'
import { describeStatus, emptyMessage, useDailyBars, type EmptyMessage } from './useDailyBars'
import './market.css'

const RANGE_BUTTONS: Range[] = ['1D', '5D', '1M', '3M', '6M', '1Y', '5Y']

const LINE_NAMES: Record<SessionLine, string> = { median: 'Median', mean: 'Mean' }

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

// The header shares one row with the tab strip, so as its room narrows it drops, in order: an
// overlay's session dates (the readout names them too), the legend, the style buttons, the
// change, the overlay button (OVER still works), and then tightens the range buttons. Widths are
// in em beside the tabs, measured with every range button and five sessions.
const FOLDS = [70, 52, 46, 36, 32]
const OVERLAY_FOLDS = [89, ...FOLDS]

// How many of the header's items have been dropped, as listed above.
function useFold(element: RefObject<HTMLElement | null>, overlaid: boolean): number {
  const textSize = useAppState((s) => s.textSize)
  const [fold, setFold] = useState(0)
  useLayoutEffect(() => {
    const el = element.current!
    // The panel's tab group may hold other panels, whose tabs take part of the header's row.
    const head = el.closest('.panel')?.querySelector('.panel-head')
    const tabs = head?.querySelector('.panel-tabs')
    const folds = overlaid ? OVERLAY_FOLDS : FOLDS
    const measure = (): void => {
      const room = (head?.clientWidth ?? el.clientWidth) - (tabs?.scrollWidth ?? 0)
      const em = room / parseFloat(getComputedStyle(el).fontSize)
      // Without an overlay there are no session dates to drop.
      setFold(folds.filter((width) => em < width).length + (overlaid ? 0 : 1))
    }
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    if (tabs) observer.observe(tabs)
    measure()
    return () => observer.disconnect()
  }, [element, textSize, overlaid])
  return fold
}

// Today's date in New York, checked each minute. Candle requests start from it, so they change
// once a day rather than on every render.
function useEasternDate(): string {
  const [date, setDate] = useState(() => easternParts(Date.now()).date)
  useEffect(() => {
    const timer = setInterval(() => setDate(easternParts(Date.now()).date), 60_000)
    return () => clearInterval(timer)
  }, [])
  return date
}

function ChartCanvas({
  data,
  onHover
}: {
  data: ChartData | null
  onHover: (time: number | null) => void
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

// The session `back` sessions before the latest, in its colour and opacity.
function sessionStyle(back: number): CSSProperties {
  const slot = sessionSlot(back)
  return { background: `var(--series-${slot})`, opacity: `var(--series-opacity-${slot})` }
}

function TimelineReadout({
  data,
  hover
}: {
  data: TimelineData
  hover: Signal<number | null>
}): React.JSX.Element {
  const hovered = useSyncExternalStore(hover.subscribe, hover.get)
  const found = hovered === null ? -1 : indexAt(data.bars, hovered)
  const i = found >= 0 ? found : data.bars.length - 1
  const bar = data.bars[i]
  const before = i > 0 ? data.bars[i - 1].close : data.previousClose
  const change = before ? percentChange(bar.close, before) : null
  return (
    <div className="chart-readout num" aria-live="off">
      <span className="readout-date">
        {data.kind === 'daily' ? formatSession(bar.time) : `${formatIntradayTime(bar.time)} ET`}
      </span>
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

// Each session's close at the time of day under the crosshair, or at the latest bar's time.
function OverlayReadout({
  data,
  hover
}: {
  data: OverlayData
  hover: Signal<number | null>
}): React.JSX.Element {
  const hovered = useSyncExternalStore(hover.subscribe, hover.get)
  const time = hovered ?? data.sessions.at(-1)!.bars.at(-1)!.time
  const valueAt = (points: readonly { time: number }[]): number => {
    const i = indexAt(points, time)
    return i >= 0 && points[i].time === time ? i : -1
  }
  return (
    <div className="chart-readout num" aria-live="off">
      <span className="readout-date">{formatOverlayTime(time)} ET</span>
      {data.sessions.map((session, i) => {
        const back = data.sessions.length - 1 - i
        const j = valueAt(session.bars)
        return (
          <span
            key={session.date}
            className={`readout-session${back === 0 ? ' latest' : ''}`}
            title={sessionTitle(session.date)}
          >
            <span className="swatch" style={sessionStyle(back)} />
            <i>{sessionLabel(session.date)}</i>
            {j >= 0 ? formatPrice(session.bars[j].close) : '–'}
          </span>
        )
      })}
      {data.lines.map((line) => {
        const j = valueAt(line.points)
        return (
          <span key={line.kind} className="readout-across">
            <i>{LINE_NAMES[line.kind]}</i>
            {j >= 0 ? formatPrice(line.points[j].value) : '–'}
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

// Names each session by date, and switches the lines across them on and off.
function OverlayLegend({
  data,
  dates,
  across,
  onAcross
}: {
  data: OverlayData
  dates: boolean
  across: SessionLine[]
  onAcross: (across: SessionLine[]) => void
}): React.JSX.Element {
  return (
    <div className="chart-legend">
      {dates &&
        data.sessions.map((session, i) => (
          <span key={session.date} title={sessionTitle(session.date)}>
            <i className="swatch line" style={sessionStyle(data.sessions.length - 1 - i)} />
            {sessionLabel(session.date)}
          </span>
        ))}
      {(Object.keys(LINE_NAMES) as SessionLine[]).map((kind) => {
        const on = across.includes(kind)
        return (
          <button
            key={kind}
            type="button"
            className="legend-toggle"
            aria-pressed={on}
            title={`${LINE_NAMES[kind]} across sessions at each time of day`}
            onClick={() => onAcross(on ? across.filter((k) => k !== kind) : [...across, kind])}
          >
            <i className={`swatch across ${kind}`} />
            {LINE_NAMES[kind]}
          </button>
        )
      })}
    </div>
  )
}

// The symbol, its latest price and the change on the session, live from the stream when a quote
// has arrived. Its own component, so a quote re-renders only the header.
function ChartQuote({
  symbol,
  data,
  status,
  statusKind,
  showChange
}: {
  symbol: string | null
  data: ChartData | null
  status: string | null
  statusKind: string
  showChange: boolean
}): React.JSX.Element {
  const symbols = symbol ? [symbol] : []
  const quote = useQuotes(symbols)[symbol ?? '']
  // A few daily closes, for a close the stream no longer holds once it has moved to the next day.
  const daily = useDailyBars(symbols, '5D', 1)[symbol ?? '']
  const now = useSessionNow()
  const priced = sessionPrice(quote, now, closesIn(daily?.bars ?? []))
  const last = priced?.price ?? data?.last ?? null
  const base = priced ? priced.base : (data?.base ?? null)
  const change =
    last !== null && base ? { points: last - base, percent: percentChange(last, base) } : null
  const trade = priced ? describeTrade(priced) : undefined
  return (
    <span className="chart-quote">
      <strong>{symbol ?? 'No symbol'}</strong>
      {last !== null && (
        <span className="chart-last num" title={trade}>
          {formatPrice(last)}
        </span>
      )}
      {priced && <SessionTag session={priced.session} title={trade} />}
      {change && showChange && (
        <span className={`num delta ${change.points >= 0 ? 'pos' : 'neg'}`}>
          {formatSigned(change.points)} ({formatSigned(change.percent)}%)
        </span>
      )}
      {status && (
        <span className={`status-chip ${statusKind}`} title={status}>
          {status}
        </span>
      )}
    </span>
  )
}

function intradayEmpty(
  symbol: string,
  stream: LinkState | undefined,
  complete: boolean
): EmptyMessage {
  switch (stream?.state) {
    case undefined:
    case 'off':
    case 'rejected':
      return {
        icon: 'key',
        title: 'Not connected to Tastytrade',
        detail: 'Intraday bars stream from Tastytrade. Sign in under Settings → Brokers.',
        needsKey: true
      }
    case 'connecting':
    case 'retrying':
      return { icon: 'clock', title: 'Connecting to Tastytrade', detail: describeLink(stream) }
    case 'connected':
      return complete
        ? {
            icon: 'chart',
            title: `No intraday bars for ${symbol}`,
            detail: 'The stream has none for the last sessions.'
          }
        : { icon: 'clock', title: `Loading ${symbol}`, detail: 'Streaming intraday bars.' }
  }
}

const STYLES: { style: ChartStyle; title: string; path: string }[] = [
  {
    style: 'candle',
    title: 'Candles',
    path: 'M6 3v3M6 13v4M4 6h4v7H4zM14 5v3M14 12v3M12 8h4v4h-4z'
  },
  { style: 'line', title: 'Line', path: 'M2.5 14.5l4.5-5 3.5 3 6.5-8' }
]

const OVERLAY_ICON = 'M2.5 7.5l4-3 4 2.5 7-4M2.5 12l4-3 4 2.5 7-4M2.5 16.5l4-3 4 2.5 7-4'

// What a chart of `symbol` drawn to `spec` shows, or the message shown while it has no bars.
interface Chart {
  data: ChartData | null
  hasData: boolean
  overlaid: boolean
  status: string | null
  statusKind: string
  empty: EmptyMessage | null | undefined
}

function useChart(spec: ChartSpec, symbol: string | null): Chart {
  const plan = intradayRange(spec)

  const daily = useDailyBars(
    symbol && !plan ? [symbol] : [],
    spec.range,
    lookbackFor(spec.derived),
    true
  )[symbol ?? '']

  // The same request whether or not the sessions are overlaid, so switching is instant.
  const today = useEasternDate()
  const candles = useCandles(
    symbol && plan
      ? {
          symbol,
          period: plan.period,
          from: sessionsStart(
            today,
            plan.sessions + lookbackSessions(lookbackFor(spec.derived), plan.barMinutes)
          )
        }
      : null
  )
  const stream = useBrokerStatus()?.stream
  const now = useSessionNow()

  const data = useMemo(() => {
    if (!symbol) return null
    if (plan) {
      return candles.bars.length
        ? intradayData(candles.bars, candles.complete, plan.sessions, spec, symbol, now)
        : null
    }
    return daily ? dailyData(daily, spec, symbol) : null
  }, [symbol, plan, candles, daily, spec, now])

  const hasData = data !== null && (data.kind === 'overlay' ? data.sessions : data.bars).length > 0
  const status = plan
    ? stream && stream.state !== 'connected'
      ? describeLink(stream)
      : null
    : daily && describeStatus(daily.status)
  const statusKind = plan
    ? stream?.state === 'rejected'
      ? 'error'
      : ''
    : (daily?.status.state ?? '')
  const empty = !symbol
    ? emptyMessage(null, undefined)
    : hasData
      ? null
      : plan
        ? intradayEmpty(symbol, stream, candles.complete)
        : daily && emptyMessage(symbol, daily.status)
  return {
    data,
    hasData,
    overlaid: plan !== null && spec.grouping === 'session',
    status,
    statusKind,
    empty
  }
}

function ChartArea({ chart: { data, hasData, empty } }: { chart: Chart }): React.JSX.Element {
  const [hover] = useState(() => signal<number | null>(null))
  return (
    <div className="chart-body">
      <ChartCanvas data={data} onHover={hover.set} />
      {data &&
        hasData &&
        (data.kind === 'overlay' ? (
          <OverlayReadout data={data} hover={hover} />
        ) : (
          <TimelineReadout data={data} hover={hover} />
        ))}
      {empty && <MarketEmpty message={empty} />}
    </div>
  )
}

// The chart without its header, for a preview such as the chart builder's.
export function ChartBody({
  spec,
  symbol
}: {
  spec: ChartSpec
  symbol: string | null
}): React.JSX.Element {
  return <ChartArea chart={useChart(spec, symbol)} />
}

export function ChartPanel({ panel, layoutKey }: PanelProps): React.JSX.Element {
  const spec = panel.chart ?? DEFAULT_CHART
  const focused = useWindow().focusedSymbol
  const symbol = spec.symbol ?? focused
  const chart = useChart(spec, symbol)
  const { data, hasData, overlaid, status, statusKind } = chart

  const root = useRef<HTMLDivElement>(null)
  const width = useFold(root, overlaid)

  const change = (c: ChartChange): void =>
    dispatch({
      type: 'updateChart',
      key: layoutKey,
      panelId: panel.id,
      chart: chartChange(c, spec)
    })

  // A status chip takes the session dates' or legend's room.
  const fold = width + (status && hasData ? 1 : 0)

  return (
    <div className="chart-panel" ref={root}>
      <PanelHeader
        sub={
          <ChartQuote
            symbol={symbol}
            data={hasData ? data : null}
            status={hasData ? status : null}
            statusKind={statusKind}
            showChange={fold < 4}
          />
        }
      >
        <div className={`chart-actions${fold >= 6 ? ' tight' : ''}`}>
          {fold < 2 &&
            (data?.kind === 'overlay' ? (
              <OverlayLegend
                data={data}
                dates={fold < 1}
                across={spec.across ?? ['median']}
                onAcross={(across) => change({ across })}
              />
            ) : (
              !overlaid && <Legend spec={spec} />
            ))}
          {fold < 3 && (
            <nav className="seg chart-styles" aria-label="Chart style">
              {STYLES.map(({ style, title, path }) => (
                <button
                  key={style}
                  type="button"
                  title={title}
                  aria-pressed={spec.style === style}
                  onClick={() => change({ style })}
                >
                  <svg viewBox="0 0 20 20" aria-hidden="true">
                    <path d={path} />
                  </svg>
                </button>
              ))}
            </nav>
          )}
          {fold < 5 && (
            <nav className="seg chart-styles" aria-label="Sessions">
              <button
                type="button"
                title={
                  overlaid
                    ? 'Sessions overlaid on one time of day (NOOVER to separate)'
                    : 'Overlay the last five sessions on one time of day (OVER)'
                }
                aria-pressed={overlaid}
                onClick={() => change({ overlay: !overlaid })}
              >
                <svg viewBox="0 0 20 20" aria-hidden="true">
                  <path d={OVERLAY_ICON} />
                </svg>
              </button>
            </nav>
          )}
          <nav className="seg" aria-label="Range">
            {RANGE_BUTTONS.map((range) => (
              <button
                key={range}
                type="button"
                aria-pressed={spec.range === range}
                onClick={() => change({ range })}
              >
                {range}
              </button>
            ))}
          </nav>
        </div>
      </PanelHeader>
      <ChartArea chart={chart} />
    </div>
  )
}
