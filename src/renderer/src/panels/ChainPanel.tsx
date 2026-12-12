import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type {
  Greeks,
  LinkState,
  OptionChain,
  OptionExpiration,
  OptionStrike,
  Quote
} from '../../../shared/broker'
import { useGreeks, useQuotes } from '../broker/market'
import { describeLink, useBrokerStatus } from '../broker/status'
import { DataTable, type Column } from '../components/DataTable'
import { EmptyState } from '../components/EmptyState'
import { PanelHeader } from '../layout/PanelHeader'
import { useWindow } from '../store'
import { requestUi } from '../ui'
import { formatPrice, formatVolume } from './format'
import './market.css'
import './ChainPanel.css'

// Only the strikes shown are subscribed, so a chain of hundreds of strikes costs the stream a
// few dozen symbols.
const STRIKES_EACH_SIDE = 10
// The strikes shown move only once the money is this many rows from their centre, so a price
// sitting between two strikes neither churns subscriptions nor shifts rows under the pointer.
const RECENTRE_AFTER = 3
// Chains change once a day. Keeping them a while spares Tastytrade a request each time the
// focus moves back to a symbol.
const CHAIN_CACHE_MS = 10 * 60_000

const chains = new Map<string, { at: number; chain: Promise<OptionChain> }>()

function loadChain(symbol: string): Promise<OptionChain> {
  const held = chains.get(symbol)
  if (held && Date.now() - held.at < CHAIN_CACHE_MS) return held.chain
  const chain = window.api.broker.chain(symbol)
  chains.set(symbol, { at: Date.now(), chain })
  chain.catch(() => {
    if (chains.get(symbol)?.chain === chain) chains.delete(symbol)
  })
  return chain
}

// Electron puts its own words in front of an error from the main process.
const reason = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(
    /^Error invoking remote method '[^']*': (Error: )?/,
    ''
  )

type Load =
  | { state: 'loading' }
  | { state: 'ready'; chain: OptionChain }
  | { state: 'error'; message: string }

const LOADING: Load = { state: 'loading' }

function useChain(symbol: string | null, connected: boolean, attempt: number): Load {
  const key = `${symbol} ${attempt}`
  const [result, setResult] = useState<{ key: string; load: Load } | null>(null)
  useEffect(() => {
    if (!symbol || !connected) return
    let live = true
    loadChain(symbol).then(
      (chain) => live && setResult({ key, load: { state: 'ready', chain } }),
      (error) => live && setResult({ key, load: { state: 'error', message: reason(error) } })
    )
    return () => {
      live = false
    }
  }, [key, symbol, connected])
  return result?.key === key ? result.load : LOADING
}

function priceOf(quote: Quote | undefined): number | null {
  if (!quote) return null
  if (quote.last !== null) return quote.last
  if (quote.bid !== null && quote.ask !== null) return (quote.bid + quote.ask) / 2
  return quote.prevClose
}

function nearest(strikes: OptionStrike[], price: number): number {
  let best = 0
  strikes.forEach((s, i) => {
    if (Math.abs(s.strike - price) < Math.abs(strikes[best].strike - price)) best = i
  })
  return best
}

// Several roots can expire on one date (SPX in the morning, SPXW in the afternoon).
const expiryKey = (e: OptionExpiration): string => `${e.date} ${e.settlement} ${e.type}`

function expiryLabel(e: OptionExpiration, year: string): string {
  const date = new Date(`${e.date}T00:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: e.date.startsWith(year) ? undefined : 'numeric'
  })
  // Most expirations are weeklies, so only the others are named.
  const type = e.type === 'Regular' ? 'Monthly' : e.type !== 'Weekly' && e.type
  return [date, `${e.daysToExpiration}d`, type, e.settlement === 'AM' && 'AM settled']
    .filter(Boolean)
    .join(' · ')
}

const DASH = '–'
const cents = (n: number | null | undefined): string => (n == null ? DASH : n.toFixed(2))
const signed = (n: number | null | undefined): string =>
  n == null ? DASH : `${n < 0 ? '−' : ''}${Math.abs(n).toFixed(2)}`
const percent = (n: number | null | undefined): string =>
  n == null ? DASH : `${(n * 100).toFixed(1)}%`
const count = (n: number | null | undefined): string => (n == null ? DASH : formatVolume(n))
const strikeText = (n: number): string => n.toFixed(2).replace(/\.?0+$/, '')

interface Side {
  quote?: Quote
  greeks?: Greeks
}

interface Row {
  strike: number
  call: Side
  put: Side
  atm: boolean
  itm: 'call' | 'put' | null
}

// Calls mirror puts around the strike, so bid and ask sit nearest it on both sides. A column
// is dropped together with its twin on the other side, outermost pair first.
function sideColumns(side: 'call' | 'put'): Column<Row>[] {
  const column = (
    id: string,
    header: string,
    priority: number,
    group: string,
    render: (s: Side) => string,
    minor = false
  ): Column<Row> => ({
    id: `${side}-${id}`,
    header,
    priority,
    group,
    numeric: true,
    className: minor ? `${side} minor` : side,
    render: (row) => render(row[side])
  })
  const bid = column('bid', 'Bid', 90, 'quote', (s) => cents(s.quote?.bid))
  const ask = column('ask', 'Ask', 90, 'quote', (s) => cents(s.quote?.ask))
  const delta = column('delta', 'Delta', 70, 'delta', (s) => signed(s.greeks?.delta))
  const iv = column('iv', 'IV', 60, 'iv', (s) => percent(s.greeks?.volatility), true)
  const volume = column('volume', 'Vol', 40, 'volume', (s) => count(s.quote?.dayVolume), true)
  return side === 'call' ? [volume, iv, delta, bid, ask] : [bid, ask, delta, iv, volume]
}

const COLUMNS: Column<Row>[] = [
  ...sideColumns('call'),
  {
    id: 'strike',
    header: 'Strike',
    priority: 100,
    className: 'strike num',
    render: (row) => strikeText(row.strike)
  },
  ...sideColumns('put')
]

const rowClass = (row: Row): string | undefined =>
  [row.atm && 'atm', row.itm && `itm-${row.itm}`].filter(Boolean).join(' ') || undefined

function ChainTable({
  expiration,
  price
}: {
  expiration: OptionExpiration
  price: number | null
}): React.JSX.Element {
  const strikes = expiration.strikes
  const atm = price === null ? null : nearest(strikes, price)
  const [centre, setCentre] = useState(atm ?? Math.floor(strikes.length / 2))
  if (atm !== null && Math.abs(atm - centre) > RECENTRE_AFTER) setCentre(atm)

  const from = Math.max(0, centre - STRIKES_EACH_SIDE)
  const shown = useMemo(
    () => strikes.slice(from, centre + STRIKES_EACH_SIDE + 1),
    [strikes, from, centre]
  )
  const symbols = shown.flatMap((s) => [s.callStreamer, s.putStreamer])
  const quotes = useQuotes(symbols)
  const greeks = useGreeks(symbols)

  const rows = shown.map((s): Row => ({
    strike: s.strike,
    call: { quote: quotes[s.callStreamer], greeks: greeks[s.callStreamer] },
    put: { quote: quotes[s.putStreamer], greeks: greeks[s.putStreamer] },
    atm: atm !== null && strikes[atm] === s,
    itm: price === null || s.strike === price ? null : s.strike < price ? 'call' : 'put'
  }))

  // The middle row is scrolled to the middle when the strikes shown change.
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const scroller = box.current?.querySelector<HTMLElement>('.data-table')
    const row = scroller?.querySelectorAll<HTMLElement>('tbody tr')[centre - from]
    if (!scroller || !row) return
    const top =
      row.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
    scroller.scrollTop = top - (scroller.clientHeight - row.offsetHeight) / 2
  }, [centre, from])

  return (
    <div className="chain-table" ref={box}>
      <div className="chain-sides" aria-hidden="true">
        <span>Calls</span>
        <span>Puts</span>
      </div>
      <DataTable
        columns={COLUMNS}
        rows={rows}
        rowKey={(row) => String(row.strike)}
        rowClass={rowClass}
        label={`Option chain, ${expiration.date}`}
      />
    </div>
  )
}

const ICONS = {
  chain: <path d="M3.5 6h6M14.5 6h6M3.5 12h6M14.5 12h6M3.5 18h6M14.5 18h6M12 3.5v17" />,
  plug: <path d="M9 3.5v4M15 3.5v4M6.5 7.5h11v3.5a5.5 5.5 0 0 1-11 0zM12 16.5v4" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  alert: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5v5.5M12 16.3v.2" />
    </>
  )
}

function Notice({
  icon,
  heading,
  children,
  action
}: {
  icon: keyof typeof ICONS
  heading: string
  children: ReactNode
  action?: { label: string; run(): void }
}): React.JSX.Element {
  return (
    <div className="market-empty" role="status">
      <EmptyState icon={ICONS[icon]} heading={heading}>
        {children}
        {action && (
          <button type="button" onClick={action.run}>
            {action.label}
          </button>
        )}
      </EmptyState>
    </div>
  )
}

export function ChainPanel(): React.JSX.Element {
  const underlying = useWindow().focusedSymbol
  const status = useBrokerStatus()
  const session: LinkState = status?.session ?? { state: 'connecting' }
  const [attempt, setAttempt] = useState(0)
  const load = useChain(underlying, session.state === 'connected', attempt)
  const quote = useQuotes(underlying ? [underlying] : [])[underlying ?? '']
  const price = priceOf(quote)
  // Kept across symbols, so the same date stays picked when it exists.
  const [picked, setPicked] = useState<string | null>(null)

  const chain = load.state === 'ready' ? load.chain : null
  const expirations = chain?.expirations ?? []
  const expiration =
    expirations.find((e) => expiryKey(e) === picked) ??
    expirations.find((e) => e.date === picked?.split(' ')[0]) ??
    expirations[0]

  let body: React.JSX.Element
  if (!underlying) {
    body = (
      <Notice icon="chain" heading="No symbol">
        Focus a symbol to see its options, or type AAPL OC in the command bar.
      </Notice>
    )
  } else if (session.state === 'off' || session.state === 'rejected') {
    body = (
      <Notice
        icon="plug"
        heading="Not connected to Tastytrade"
        action={{ label: 'Open settings', run: () => requestUi('settings') }}
      >
        {session.state === 'rejected'
          ? session.message
          : 'Option chains come from Tastytrade. Add the client secret and refresh token under Brokers in settings.'}
      </Notice>
    )
  } else if (chain && expiration) {
    body = (
      <ChainTable
        key={`${underlying} ${expiryKey(expiration)}`}
        expiration={expiration}
        price={price}
      />
    )
  } else if (chain) {
    body = (
      <Notice icon="chain" heading={`No options for ${underlying}`}>
        Tastytrade lists no option chain for this symbol.
      </Notice>
    )
  } else if (load.state === 'error') {
    body = (
      <Notice
        icon="alert"
        heading="The chain did not load"
        action={{ label: 'Try again', run: () => setAttempt((n) => n + 1) }}
      >
        {load.message}
      </Notice>
    )
  } else if (session.state !== 'connected') {
    body = (
      <Notice icon="clock" heading="Connecting to Tastytrade">
        {session.state === 'retrying'
          ? session.message
          : `The ${underlying} chain loads once the connection is up.`}
      </Notice>
    )
  } else {
    body = (
      <Notice icon="clock" heading={`Loading ${underlying} options`}>
        Reading the chain from Tastytrade.
      </Notice>
    )
  }

  const stream = status && status.stream.state !== 'connected' ? describeLink(status.stream) : null
  return (
    <div className="chain-panel">
      <PanelHeader
        sub={
          underlying && (
            <span className="chain-quote">
              <strong>{underlying}</strong>
              {price !== null && <span className="num">{formatPrice(price)}</span>}
              {chain && chain.multiplier !== 100 && (
                <span className="chain-multiplier num">×{chain.multiplier}</span>
              )}
              {chain && stream && (
                <span className="status-chip" title={`Quotes and greeks: ${stream}`}>
                  {stream}
                </span>
              )}
            </span>
          )
        }
      >
        {expiration && (
          <select
            className="chain-expiry"
            aria-label="Expiration"
            value={expiryKey(expiration)}
            onChange={(e) => setPicked(e.target.value)}
          >
            {expirations.map((e) => (
              <option key={expiryKey(e)} value={expiryKey(e)}>
                {expiryLabel(e, expirations[0].date.slice(0, 4))}
              </option>
            ))}
          </select>
        )}
      </PanelHeader>
      {body}
    </div>
  )
}
