import { memo, useEffect, useMemo, useState } from 'react'
import type { Quote } from '../../../shared/broker'
import type { DailyBars } from '../../../shared/market'
import { closesIn, sessionPrice, type TradingSession } from '../../../shared/quotes'
import { useQuotes } from '../broker/market'
import { useBrokerStatus } from '../broker/status'
import { DataTable, type Column } from '../components/DataTable'
import { PanelHeader } from '../layout/PanelHeader'
import { currentWindowId, dispatch, useWindow } from '../store'
import { describeTrade, formatPrice, formatSigned, percentChange } from './format'
import { MarketEmpty } from './MarketEmpty'
import { SessionTag } from './SessionTag'
import { useSessionNow } from '../shell/market'
import { NO_KEY_MESSAGE, useDailyBars } from './useDailyBars'
import './market.css'

interface Row {
  symbol: string
  last: number | null
  change: number | null
  closes: number[]
  // The session the streamed last trade came from, and its hover text.
  session?: TradingSession | null
  trade?: string
}

// From Massive's daily bars: the last close, its change, and the month's closes.
function dailyRow(symbol: string, result: DailyBars | undefined): Row {
  const bars = result?.bars ?? []
  const last = bars.at(-1)
  const previous = bars.at(-2)
  return {
    symbol,
    last: last?.close ?? null,
    change: last && previous ? percentChange(last.close, previous.close) : null,
    closes: bars.slice(result?.start ?? 0).map((b) => b.close)
  }
}

// The streamed latest trade, from any session, and its change from the last regular close,
// once there is a quote. Massive's bars fill in closes the stream does not hold.
function liveRow(
  row: Row,
  quote: Quote | undefined,
  result: DailyBars | undefined,
  now: number
): Row & { live: boolean } {
  const priced = sessionPrice(quote, now, closesIn(result?.bars ?? []))
  return priced
    ? {
        ...row,
        last: priced.price,
        change: priced.change,
        session: priced.session,
        trade: describeTrade(priced),
        live: priced.live
      }
    : { ...row, live: false }
}

// Memoised so a quote update redraws the numbers, not every row's path.
const Sparkline = memo(function Sparkline({ values }: { values: number[] }): React.JSX.Element {
  const low = Math.min(...values)
  const span = Math.max(...values) - low || 1
  const points = values.map(
    (v, i) =>
      `${((i / (values.length - 1)) * 100).toFixed(1)},${(28 - ((v - low) / span) * 26).toFixed(1)}`
  )
  return (
    <svg className="spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
      <path d={`M${points.join('L')}`} />
    </svg>
  )
})

const COLUMNS: Column<Row>[] = [
  {
    id: 'symbol',
    header: 'Symbol',
    priority: 100,
    render: (row) => <span className="sym">{row.symbol}</span>
  },
  {
    id: 'last',
    header: 'Last',
    priority: 90,
    numeric: true,
    render: (row) =>
      row.last === null ? (
        '–'
      ) : (
        <span title={row.trade}>
          <SessionTag session={row.session} />
          {formatPrice(row.last)}
        </span>
      )
  },
  {
    id: 'change',
    header: 'Chg %',
    priority: 80,
    numeric: true,
    render: (row) =>
      row.change === null ? (
        '–'
      ) : (
        <span className={`delta ${row.change >= 0 ? 'pos' : 'neg'}`}>
          {formatSigned(row.change)}%
        </span>
      )
  },
  {
    id: 'trend',
    header: '30 days',
    priority: 50,
    numeric: true,
    render: (row) => (row.closes.length > 1 ? <Sparkline values={row.closes} /> : null)
  }
]

export function WatchlistPanel(): React.JSX.Element {
  const [symbols, setSymbols] = useState<string[]>([])
  const focused = useWindow().focusedSymbol
  useEffect(() => {
    window.api.market.watchlist().then(setSymbols)
  }, [])
  // One month of bars, plus the close before it for the first day's change.
  const results = useDailyBars(symbols, '1M', 1)
  const quotes = useQuotes(symbols)
  const broker = useBrokerStatus()

  const now = useSessionNow()

  const daily = useMemo(() => symbols.map((s) => dailyRow(s, results[s])), [symbols, results])
  const rows = useMemo(
    () => daily.map((row) => liveRow(row, quotes[row.symbol], results[row.symbol], now)),
    [daily, quotes, results, now]
  )
  const streaming = broker?.stream.state === 'connected' && symbols.some((s) => quotes[s])
  const live = streaming && rows.some((row) => row.live)

  const states = symbols.map((s) => results[s]?.status.state)
  const cached = symbols.some((s) => results[s]?.bars.length)
  const queued = states.filter((s) => s === 'queued').length
  const chip: { state: string; text: string } | null = queued
    ? { state: 'queued', text: `${queued} waiting for rate limit` }
    : states.includes('loading')
      ? { state: 'loading', text: 'Loading' }
      : states.includes('error')
        ? { state: 'error', text: 'Some symbols did not load' }
        : states.includes('no-key')
          ? { state: 'no-key', text: 'No Massive key' }
          : null

  // Without a Massive key the stream alone can still fill the list.
  if (states.includes('no-key') && !cached && !streaming) {
    return <MarketEmpty message={NO_KEY_MESSAGE} />
  }

  const chipView = chip && <span className={`status-chip ${chip.state}`}>{chip.text}</span>
  return (
    <div className="watchlist-panel">
      <PanelHeader
        sub={
          streaming ? (
            <span className="watchlist-sub">
              {broker?.synthetic ? 'Synthetic' : live ? 'Live' : 'Last trade'}
              {chipView}
            </span>
          ) : (
            (chipView ?? 'Daily close')
          )
        }
      />
      <DataTable
        columns={COLUMNS}
        rows={rows}
        rowKey={(row) => row.symbol}
        selected={focused}
        onSelect={(symbol) => dispatch({ type: 'focusSymbol', window: currentWindowId(), symbol })}
        label="Watchlist"
      />
    </div>
  )
}
