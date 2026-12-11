import { useEffect, useState } from 'react'
import type { DailyBars } from '../../../shared/market'
import { DataTable, type Column } from '../components/DataTable'
import { PanelHeader } from '../layout/PanelHeader'
import { currentWindowId, dispatch, useWindow } from '../store'
import { formatPrice, formatSigned, percentChange } from './format'
import { MarketEmpty } from './MarketEmpty'
import { NO_KEY_MESSAGE, useDailyBars } from './useDailyBars'
import './market.css'

interface Row {
  symbol: string
  last: number | null
  change: number | null
  closes: number[]
}

function toRow(symbol: string, result: DailyBars | undefined): Row {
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

function Sparkline({ values }: { values: number[] }): React.JSX.Element {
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
}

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
    render: (row) => (row.last === null ? '–' : formatPrice(row.last))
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

  if (states.includes('no-key') && !cached) return <MarketEmpty message={NO_KEY_MESSAGE} />

  return (
    <div className="watchlist-panel">
      <PanelHeader
        sub={
          chip ? <span className={`status-chip ${chip.state}`}>{chip.text}</span> : 'Daily close'
        }
      />
      <DataTable
        columns={COLUMNS}
        rows={symbols.map((symbol) => toRow(symbol, results[symbol]))}
        rowKey={(row) => row.symbol}
        selected={focused}
        onSelect={(symbol) => dispatch({ type: 'focusSymbol', window: currentWindowId(), symbol })}
        label="Watchlist"
      />
    </div>
  )
}
