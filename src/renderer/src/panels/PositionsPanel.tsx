import { useEffect, useMemo, useState } from 'react'
import type { Account, Balance, BrokerStatus, Position } from '../../../shared/broker'
import { useQuotes } from '../broker/market'
import { describeLink, useBrokerStatus } from '../broker/status'
import { DataTable, type Column } from '../components/DataTable'
import { EmptyState } from '../components/EmptyState'
import { PanelHeader } from '../layout/PanelHeader'
import { currentWindowId, dispatch, useWindow } from '../store'
import { formatPrice, formatSigned } from './format'
import { MarketEmpty } from './MarketEmpty'
import {
  livePrice,
  parseOcc,
  positionFigures,
  sortPositions,
  type Figures
} from '../../../shared/positions'
import type { EmptyMessage } from './useDailyBars'
import './market.css'
import './PositionsPanel.css'

// Tastytrade publishes no request quotas; twice a minute keeps balances and positions current
// without leaning on it. Prices in between come from the stream.
const REFRESH_MS = 30_000

interface Portfolio {
  account: string
  balance: Balance | null
  positions: Position[] | null
  // Why the latest read failed; what an earlier read returned is kept meanwhile.
  error: string | null
}

// ipcRenderer.invoke wraps the broker's message in "Error invoking remote method '…': Error: ".
function reason(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, '')
}

// Reads the account's balances and positions now, then every REFRESH_MS while the panel is
// shown and whenever the window regains focus.
function usePortfolio(account: string | null): Portfolio | null {
  const [portfolio, setPortfolio] = useState<Portfolio | null>(null)
  useEffect(() => {
    if (!account) return
    let live = true
    const read = (): void => {
      if (document.visibilityState === 'hidden') return
      void Promise.allSettled([
        window.api.broker.balances(account),
        window.api.broker.positions(account)
      ]).then(([balance, positions]) => {
        if (!live) return
        const failed = [balance, positions].find(
          (r): r is PromiseRejectedResult => r.status === 'rejected'
        )
        setPortfolio((old) => {
          const kept = old?.account === account ? old : null
          return {
            account,
            balance: balance.status === 'fulfilled' ? balance.value : (kept?.balance ?? null),
            positions:
              positions.status === 'fulfilled'
                ? sortPositions(positions.value)
                : (kept?.positions ?? null),
            error: failed ? reason(failed.reason) : null
          }
        })
      })
    }
    read()
    const timer = setInterval(read, REFRESH_MS)
    window.addEventListener('focus', read)
    return () => {
      live = false
      clearInterval(timer)
      window.removeEventListener('focus', read)
    }
  }, [account])
  return portfolio?.account === account ? portfolio : null
}

const NO_ACCOUNTS: EmptyMessage = {
  icon: 'alert',
  title: 'No open accounts',
  detail: 'Tastytrade lists no open accounts for this sign-in.'
}

function connectionMessage(status: BrokerStatus | null): EmptyMessage | null {
  const session = status?.session ?? { state: 'connecting' }
  switch (session.state) {
    case 'off':
      return {
        icon: 'key',
        title: 'Tastytrade not connected',
        detail:
          'Positions and balances come from your Tastytrade account. Connect it in Settings → Brokers.',
        needsKey: true
      }
    case 'rejected':
      return {
        icon: 'alert',
        title: 'Sign in to Tastytrade again',
        detail: session.message,
        needsKey: true
      }
    case 'connecting':
      return {
        icon: 'clock',
        title: 'Connecting to Tastytrade',
        detail: 'Positions appear once your accounts are read.'
      }
    case 'retrying':
      return { icon: 'alert', title: 'Cannot reach Tastytrade', detail: describeLink(session) }
    case 'connected':
      return status?.accounts.length ? null : NO_ACCOUNTS
  }
}

const MONEY = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const QUANTITY = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 })
const EXPIRY = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })

const formatMoney = (n: number): string => (n < 0 ? '−' : '') + MONEY.format(Math.abs(n))
const formatQuantity = (n: number): string => (n < 0 ? '−' : '') + QUANTITY.format(Math.abs(n))

// SPY   270618C00600000 → SPY, Jun 18 '27 600 C.
function SymbolCell({ symbol }: { symbol: string }): React.JSX.Element {
  const option = parseOcc(symbol)
  if (!option) return <span className="sym">{symbol}</span>
  const [year, month, day] = option.expiration.split('-').map(Number)
  return (
    <>
      <span className="sym">{option.root}</span>
      <span className="contract num">
        {EXPIRY.format(Date.UTC(year, month - 1, day))} ’{String(year).slice(2)} {option.strike}{' '}
        {option.right}
      </span>
    </>
  )
}

function Change({ value, unit = '' }: { value: number | null; unit?: string }): React.ReactNode {
  if (value === null) return '–'
  const cents = Math.round(value * 100)
  const tone = cents > 0 ? ' pos' : cents < 0 ? ' neg' : ''
  return (
    <span className={`delta${tone}`}>
      {formatSigned(value)}
      {unit}
    </span>
  )
}

interface Row {
  position: Position
  price: number | null
  figures: Figures
}

const COLUMNS: Column<Row>[] = [
  {
    id: 'symbol',
    header: 'Symbol',
    priority: 100,
    render: (row) => <SymbolCell symbol={row.position.symbol} />
  },
  {
    id: 'quantity',
    header: 'Qty',
    priority: 90,
    numeric: true,
    render: (row) => formatQuantity(row.position.quantity)
  },
  {
    id: 'cost',
    header: 'Avg cost',
    priority: 50,
    numeric: true,
    render: (row) =>
      row.position.averageOpenPrice ? formatPrice(row.position.averageOpenPrice) : '–'
  },
  {
    // The middle of the market rather than the last trade (see livePrice), so it is the mark.
    id: 'mark',
    header: 'Mark',
    priority: 80,
    numeric: true,
    render: (row) => (row.price === null ? '–' : formatPrice(row.price))
  },
  {
    id: 'day',
    header: 'Day P/L',
    priority: 70,
    numeric: true,
    render: (row) => <Change value={row.figures.dayPnl} />
  },
  {
    id: 'total',
    header: 'Total P/L',
    priority: 60,
    numeric: true,
    render: (row) => <Change value={row.figures.totalPnl} />
  },
  {
    id: 'return',
    header: 'Return',
    priority: 40,
    numeric: true,
    render: (row) => <Change value={row.figures.returnPct} unit="%" />
  }
]

const POSITIONS_ICON = (
  <path d="M12 3.5 3.5 8l8.5 4.5L20.5 8zM3.5 12l8.5 4.5 8.5-4.5M3.5 16l8.5 4.5 8.5-4.5" />
)

// Names only: the account number never reaches the page, not even as an option's value.
function AccountPicker({
  accounts,
  account,
  pick
}: {
  accounts: Account[]
  account: Account
  pick(number: string): void
}): React.JSX.Element {
  const label = (a: Account): string => `${a.name} ••${a.suffix}`
  if (accounts.length < 2) return <span>{label(account)}</span>
  return (
    <select
      className="positions-account"
      aria-label="Account"
      value={accounts.indexOf(account)}
      onChange={(e) => pick(accounts[Number(e.target.value)].number)}
    >
      {accounts.map((a, i) => (
        <option key={i} value={i}>
          {label(a)}
        </option>
      ))}
    </select>
  )
}

// Folds from the right as the header narrows: the items that do not fit wrap onto a hidden line.
function BalanceSummary({ balance }: { balance: Balance }): React.JSX.Element {
  const items: Array<[string, number | null]> = [
    ['Net liq', balance.netLiquidatingValue],
    ['Option BP', balance.derivativeBuyingPower],
    ['Stock BP', balance.equityBuyingPower]
  ]
  const updated = balance.updatedAt && new Date(balance.updatedAt).toLocaleTimeString()
  return (
    <div className="positions-summary" title={updated ? `Balances as of ${updated}` : undefined}>
      {items.map(([label, value]) => (
        <span key={label}>
          {label}
          <strong>{value === null ? '–' : formatMoney(value)}</strong>
        </span>
      ))}
    </div>
  )
}

export function PositionsPanel(): React.JSX.Element {
  const status = useBrokerStatus()
  const message = connectionMessage(status)
  const accounts = message ? [] : (status?.accounts ?? [])
  // Which account this panel shows lives here only: never saved.
  const [picked, setPicked] = useState<string | null>(null)
  const account = accounts.find((a) => a.number === picked) ?? accounts[0] ?? null
  const portfolio = usePortfolio(account?.number ?? null)
  const positions = portfolio?.positions ?? null

  const streamerSymbols = useMemo(
    () => [...new Set(positions?.flatMap((p) => p.streamerSymbol ?? []) ?? [])],
    [positions]
  )
  const quotes = useQuotes(streamerSymbols)

  const focused = useWindow().focusedSymbol
  const [clicked, setClicked] = useState<string | null>(null)

  if (message || !account) return <MarketEmpty message={message ?? NO_ACCOUNTS} />

  const rows: Row[] = (positions ?? []).map((position) => {
    const quote = position.streamerSymbol ? quotes[position.streamerSymbol] : undefined
    const price = livePrice(quote, position.mark)
    return { position, price, figures: positionFigures(position, price) }
  })
  const underlyingOf = (symbol: string | null): string | undefined =>
    rows.find((r) => r.position.symbol === symbol)?.position.underlying
  // The row last clicked while its underlying is still the window's symbol, else that
  // underlying's first row.
  const selected =
    focused && underlyingOf(clicked) === focused
      ? clicked
      : (rows.find((r) => r.position.underlying === focused)?.position.symbol ?? null)

  const error = portfolio?.error ?? null
  const empty =
    positions === null ? (
      error ? (
        <EmptyState icon={POSITIONS_ICON} heading="Positions did not load">
          {error}
        </EmptyState>
      ) : (
        <EmptyState icon={POSITIONS_ICON} heading="Reading positions">
          Asking Tastytrade for this account’s positions.
        </EmptyState>
      )
    ) : (
      <EmptyState icon={POSITIONS_ICON} heading="No open positions">
        This account holds no stocks or options right now.
      </EmptyState>
    )

  return (
    <div className="positions-panel">
      <PanelHeader sub={<AccountPicker accounts={accounts} account={account} pick={setPicked} />}>
        {error && positions !== null && (
          <span className="status-chip error" title={error}>
            Not updated: {error}
          </span>
        )}
        {portfolio?.balance && <BalanceSummary balance={portfolio.balance} />}
      </PanelHeader>
      <DataTable
        columns={COLUMNS}
        rows={rows}
        rowKey={(row) => row.position.symbol}
        selected={selected}
        onSelect={(symbol) => {
          const underlying = underlyingOf(symbol)
          if (!underlying) return
          setClicked(symbol)
          dispatch({ type: 'focusSymbol', window: currentWindowId(), symbol: underlying })
        }}
        empty={empty}
        label="Positions"
      />
    </div>
  )
}
