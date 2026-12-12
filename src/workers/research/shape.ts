import type {
  Balance,
  Greeks,
  OptionChain,
  OptionExpiration,
  OptionStrike,
  Position,
  Quote
} from '../../shared/broker'
import type { Bar, Range } from '../../shared/chart'
import { addDays, timeToDate, weekday } from '../../shared/market'
import { positionFigures } from '../../shared/positions'
import { SESSION_NAMES, sessionPrice } from '../../shared/quotes'
import type { ResearchAccount } from '../../shared/services'

// Tool results as Claude reads them: short text, with only the fields that help an answer.
// Tables are CSV with a header row; anything missing is left empty.

const round = (n: number): number => Number(n.toFixed(Math.abs(n) < 1 ? 4 : 2))
const num = (n: number | null | undefined): string => (n == null ? '' : String(round(n)))
const signed = (n: number | null): string => (n === null ? '' : `${n < 0 ? '' : '+'}${round(n)}`)
const pct = (now: number, before: number): string => signed(((now - before) / before) * 100)

const ET_TIME = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
})
const ET_SHORT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
})

export const easternTime = (ms: number): string => `${ET_TIME.format(ms)} ET`

// Leaves out what is unknown, so Claude never reads a null as zero.
function known(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null && v !== undefined))
}

function quoteFacts(q: Quote, now: number, closes: ReadonlyMap<string, number>): object {
  const price = sessionPrice(q, now, closes)
  return known({
    symbol: q.symbol,
    last: price && round(price.price),
    session: price?.session ? SESSION_NAMES[price.session] : null,
    traded: price?.time ? easternTime(price.time) : null,
    change: price?.base ? round(price.price - price.base) : null,
    changePct: price?.change != null ? Number(price.change.toFixed(2)) : null,
    fromClose:
      price?.base != null
        ? `${round(price.base)}${price.baseDate ? ` on ${price.baseDate}` : ''}`
        : null,
    bid: q.bid,
    ask: q.ask,
    day: q.dayDate,
    open: q.dayOpen,
    high: q.dayHigh,
    low: q.dayLow,
    volume: q.dayVolume
  })
}

// `closes` is each symbol's daily closes by session date, from the cache, so the change can be
// measured from the right close once the stream has moved on to the next day.
export function shapeQuotes(
  asked: readonly string[],
  quotes: readonly Quote[],
  now: number,
  closes: (symbol: string) => ReadonlyMap<string, number>
): string {
  const lines = quotes.map((q) => JSON.stringify(quoteFacts(q, now, closes(q.symbol))))
  const missing = asked.filter((s) => !quotes.some((q) => q.symbol === s))
  if (missing.length) {
    lines.push(`No quote arrived for ${missing.join(', ')}: not a symbol, or not trading now.`)
  }
  return lines.join('\n')
}

const MAX_DAILY_ROWS = 160

const barRow = (label: string, b: Bar): string =>
  [label, num(b.open), num(b.high), num(b.low), num(b.close), Math.round(b.volume)].join(',')

// Daily bars as weeks, each labelled with its first session's date.
export function toWeeks(bars: readonly Bar[]): { date: string; bar: Bar }[] {
  const weeks: { monday: string; date: string; bar: Bar }[] = []
  for (const b of bars) {
    const date = timeToDate(b.time)
    const monday = addDays(date, -((weekday(date) + 6) % 7))
    const week = weeks.at(-1)
    if (week?.monday === monday) {
      week.bar = {
        ...week.bar,
        high: Math.max(week.bar.high, b.high),
        low: Math.min(week.bar.low, b.low),
        close: b.close,
        volume: week.bar.volume + b.volume
      }
    } else {
      weeks.push({ monday, date, bar: { ...b } })
    }
  }
  return weeks.map(({ date, bar }) => ({ date, bar }))
}

// Long ranges are listed by week so the result stays short; the summary still covers every day.
export function shapeDailyBars(symbol: string, range: Range, bars: readonly Bar[]): string {
  if (!bars.length) return `No daily bars for ${symbol}.`
  const first = bars[0]
  const last = bars.at(-1)!
  const high = bars.reduce((a, b) => (b.high > a.high ? b : a))
  const low = bars.reduce((a, b) => (b.low < a.low ? b : a))
  const weekly = bars.length > MAX_DAILY_ROWS
  const rows = weekly
    ? toWeeks(bars).map((w) => barRow(w.date, w.bar))
    : bars.map((b) => barRow(timeToDate(b.time), b))
  return [
    `${symbol}, ${range}: ${bars.length} sessions from ${timeToDate(first.time)} to ${timeToDate(last.time)}. ` +
      `Close ${num(first.close)} to ${num(last.close)} (${pct(last.close, first.close)}%). ` +
      `High ${num(high.high)} on ${timeToDate(high.time)}, low ${num(low.low)} on ${timeToDate(low.time)}.` +
      (weekly ? ' Listed by week, each row dated by its first session.' : ''),
    'date,open,high,low,close,volume',
    ...rows
  ].join('\n')
}

export const MAX_INTRADAY_ROWS = 300

export function shapeIntradayBars(
  symbol: string,
  period: string,
  bars: readonly Bar[],
  complete: boolean
): string {
  if (!bars.length) {
    return `No ${period} bars for ${symbol} arrived${complete ? '' : ' in time; try again shortly'}.`
  }
  const shown = bars.slice(-MAX_INTRADAY_ROWS)
  const label = (b: Bar): string => ET_SHORT.format(b.time * 1000).replace(', ', ' ')
  const notes = [
    shown.length < bars.length ? `only the last ${shown.length} are listed` : null,
    complete ? null : 'the history had not all arrived, so earlier bars may be missing'
  ].filter(Boolean)
  return [
    `${symbol} ${period} bars, times ET, every session (pre-market, regular, after hours, overnight): ` +
      `${bars.length} from ${label(bars[0])} to ${label(bars.at(-1)!)}` +
      (notes.length ? `; ${notes.join('; ')}.` : '.'),
    'time,open,high,low,close,volume',
    ...shown.map((b) => barRow(label(b), b))
  ].join('\n')
}

const MAX_EXPIRATIONS = 24

export function shapeChain(chain: OptionChain): string {
  const listed = chain.expirations.slice(0, MAX_EXPIRATIONS)
  const lines = listed.map((e) => {
    const strikes = e.strikes.map((s) => s.strike)
    const range = strikes.length
      ? `${num(Math.min(...strikes))}-${num(Math.max(...strikes))} (${strikes.length} strikes)`
      : 'no strikes'
    return `${e.date} ${e.daysToExpiration}d ${e.type} ${e.settlement} ${range}`
  })
  const rest = chain.expirations.length - listed.length
  return [
    `${chain.underlying} options, ${chain.multiplier} shares a contract. ` +
      'Expirations: date, days left, type, settlement, strike range.',
    ...lines,
    ...(rest > 0 ? [`and ${rest} more, out to ${chain.expirations.at(-1)!.date}.`] : []),
    'option_quotes gives prices and greeks at one expiration.'
  ].join('\n')
}

// The expiration asked for, or the nearest one.
export function findExpiration(
  chain: OptionChain,
  date: string | undefined
): OptionExpiration | string {
  if (!chain.expirations.length) return `${chain.underlying} has no listed options.`
  if (!date) return chain.expirations[0]
  const found = chain.expirations.find((e) => e.date === date)
  return (
    found ??
    `${chain.underlying} has no expiration on ${date}. The nearest are ${chain.expirations
      .slice(0, 6)
      .map((e) => e.date)
      .join(', ')}.`
  )
}

// The `count` strikes nearest the underlying's price, lowest first.
export function strikesNear(
  strikes: readonly OptionStrike[],
  price: number | null,
  count: number
): OptionStrike[] {
  const sorted = [...strikes].sort((a, b) => a.strike - b.strike)
  if (price === null) {
    const middle = Math.max(0, Math.floor((sorted.length - count) / 2))
    return sorted.slice(middle, middle + count)
  }
  return [...sorted]
    .sort((a, b) => Math.abs(a.strike - price) - Math.abs(b.strike - price))
    .slice(0, count)
    .sort((a, b) => a.strike - b.strike)
}

// An underlying's price to centre strikes on: the last trade, else the middle of the market.
export function underlyingPrice(quote: Quote | undefined): number | null {
  if (!quote) return null
  if (quote.last !== null && quote.last > 0) return quote.last
  if (quote.bid !== null && quote.ask !== null && quote.ask >= quote.bid && quote.bid > 0) {
    return (quote.bid + quote.ask) / 2
  }
  return null
}

export function shapeOptionQuotes(
  symbol: string,
  expiration: OptionExpiration,
  price: number | null,
  strikes: readonly OptionStrike[],
  quotes: readonly Quote[],
  greeks: readonly Greeks[]
): string {
  const quote = new Map(quotes.map((q) => [q.symbol, q]))
  const greek = new Map(greeks.map((g) => [g.symbol, g]))
  const side = (streamer: string): string[] => {
    const q = quote.get(streamer)
    const g = greek.get(streamer)
    const iv = g?.volatility == null ? null : g.volatility * 100
    return [num(q?.bid), num(q?.ask), num(g?.delta), num(g?.theta), num(iv)]
  }
  const rows = strikes.map((s) =>
    [num(s.strike), ...side(s.callStreamer), ...side(s.putStreamer)].join(',')
  )
  const nothing = !quotes.length && !greeks.length
  return [
    `${symbol} options expiring ${expiration.date} (${expiration.daysToExpiration} days, ${expiration.settlement} settlement), ` +
      `${strikes.length} strikes nearest the underlying at ${price === null ? 'an unknown price' : num(price)}. ` +
      'IV in percent; theta per day per share.' +
      (nothing ? ' No option prices or greeks arrived, so only the strikes are listed.' : ''),
    'strike,call_bid,call_ask,call_delta,call_theta,call_iv,put_bid,put_ask,put_delta,put_theta,put_iv',
    ...rows
  ].join('\n')
}

function balanceLine(b: Balance): string {
  const parts = [
    ['net liquidating value', b.netLiquidatingValue],
    ['cash', b.cash],
    ['equity buying power', b.equityBuyingPower],
    ['option buying power', b.derivativeBuyingPower]
  ]
    .filter(([, v]) => v !== null)
    .map(([name, v]) => `${name} ${num(v as number)}`)
  const when = b.updatedAt ? ` (as of ${easternTime(b.updatedAt)})` : ''
  return parts.length ? `${parts.join(', ')}${when}.` : 'No balances.'
}

function positionRow(p: Position): string {
  const { dayPnl, totalPnl } = positionFigures(p, p.mark)
  return [
    p.symbol.replace(/\s+/g, ' '),
    p.instrumentType,
    p.quantity,
    num(p.averageOpenPrice),
    num(p.mark),
    signed(dayPnl),
    signed(totalPnl)
  ].join(',')
}

export function shapePortfolio(accounts: readonly ResearchAccount[]): string {
  if (!accounts.length) return 'No accounts: no broker is connected.'
  return accounts
    .map(({ account, balance, positions }) =>
      [
        `Account "${account}": ${balance ? balanceLine(balance) : 'balances could not be read.'}`,
        ...(positions.length
          ? [
              'Positions, with the broker mark at the last read and profit and loss in dollars:',
              'symbol,type,quantity,average_open,mark,day_pl,open_pl',
              ...positions.map(positionRow)
            ]
          : ['No positions.'])
      ].join('\n')
    )
    .join('\n\n')
}
