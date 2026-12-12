import type { Quote } from './broker'
import type { Bar } from './chart'
import { easternParts, timeToDate, weekday } from './market'

// The price to show for a symbol: its latest trade in any session, since US stocks trade 23
// hours a day on weekdays, tagged with the session it came from and measured from the last
// regular-hours close before it (docs/PLAN.md, Trading session).

const PRE_OPEN = 4 * 60
const OPEN = 9 * 60 + 30
const CLOSE = 16 * 60
const AFTER_CLOSE = 20 * 60
// Longer than any one session and shorter than the gap between a session and the same one the
// next day, so a trade this recent in the session trading now belongs to it.
const SESSION_SPAN_MS = 12 * 3_600_000

export type TradingSession = 'pre' | 'regular' | 'after' | 'overnight'

export const SESSION_TAGS: Record<Exclude<TradingSession, 'regular'>, string> = {
  pre: 'PRE',
  after: 'AH',
  overnight: 'OVN'
}

export const SESSION_NAMES: Record<TradingSession, string> = {
  pre: 'Pre-market',
  regular: 'Regular hours',
  after: 'After hours',
  overnight: 'Overnight'
}

// The US equity session trading at a moment, Eastern: overnight 8 p.m. to 4 a.m. from Sunday
// night to Friday morning, pre-market from 4:00, regular hours 9:30 to 16:00, after hours to
// 20:00. null over the weekend. Market holidays are not known yet.
export function tradingSession(ms: number): TradingSession | null {
  const { date, minute } = easternParts(ms)
  const day = weekday(date)
  if (day === 6) return null
  if (day === 0) return minute >= AFTER_CLOSE ? 'overnight' : null
  if (minute < PRE_OPEN) return 'overnight'
  if (minute < OPEN) return 'pre'
  if (minute < CLOSE) return 'regular'
  if (minute < AFTER_CLOSE) return 'after'
  return day === 5 ? null : 'overnight'
}

// The session a trade belongs to, from its time and, when the source gives it, its flag for
// extended hours. A flagged trade timed in regular hours or between sessions counts as after
// hours: on Tastytrade on 2026-12-11 the last trades after hours were flagged but timed 15:52 and
// 15:59, as trades done before the close and reported after it would be.
export function tradeSession(time: number, extended?: boolean | null): TradingSession | null {
  const session = tradingSession(time)
  if (extended == null) return session
  if (!extended) return 'regular'
  return session === 'regular' || session === null ? 'after' : session
}

export interface SessionPrice {
  price: number
  // The last regular-hours close before the trade, the session it closed, and the change from
  // it in percent.
  base: number | null
  baseDate: string | null
  change: number | null
  // When it traded, and its session as tradeSession counts it; both null when the quote does not
  // say. The session is also null for an unflagged trade timed outside every session.
  time: number | null
  session: TradingSession | null
  // True while that session is still trading.
  live: boolean
}

// From daily bars, oldest first: each session's close by its date.
export const closesIn = (bars: readonly Bar[]): Map<string, number> =>
  new Map(bars.map((bar) => [timeToDate(bar.time), bar.close]))

// `closes` is daily history by session date. The stream's own closes win over it, but it is
// needed for the close before the latest one once the stream has moved on to the next day.
export function sessionPrice(
  quote: Quote | undefined,
  now: number,
  closes: ReadonlyMap<string, number>
): SessionPrice | null {
  if (!quote || quote.last === null) return null
  const { last, lastTime, prevClose } = quote
  if (!lastTime) {
    // A source that does not say when it traded: taken as it comes.
    const change = prevClose ? ((last - prevClose) / prevClose) * 100 : null
    return {
      price: last,
      base: prevClose,
      baseDate: null,
      change,
      time: null,
      session: null,
      live: true
    }
  }

  const known = new Map(closes)
  if (quote.prevCloseDate && prevClose !== null) known.set(quote.prevCloseDate, prevClose)
  if (quote.dayDate && quote.dayClose != null) known.set(quote.dayDate, quote.dayClose)
  const session = tradeSession(lastTime, quote.lastExtended)
  // A session's close counts once it ended before the trade: earlier days, or the trade's own
  // day for a trade after 16:00 or counted as after hours.
  const traded = easternParts(lastTime)
  const afterClose = traded.minute >= CLOSE || session === 'after'
  let baseDate: string | null = null
  for (const date of known.keys()) {
    const ended = date < traded.date || (date === traded.date && afterClose)
    if (ended && (baseDate === null || date > baseDate)) baseDate = date
  }
  // A previous close the source does not date (the synthetic feed) is taken as the one before.
  const base = baseDate === null ? (quote.prevCloseDate ? null : prevClose) : known.get(baseDate)!
  return {
    price: last,
    base,
    baseDate,
    change: base ? ((last - base) / base) * 100 : null,
    time: lastTime,
    session,
    live: session !== null && session === tradingSession(now) && now - lastTime < SESSION_SPAN_MS
  }
}
