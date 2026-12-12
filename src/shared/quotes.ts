import type { Quote } from './broker'
import type { Bar } from './chart'
import { easternParts, timeToDate, weekday } from './market'

// The price to show for a symbol and its change, by the plan's trading session: regular hours
// only, so pre-market and after-hours trades are left out.

const OPEN_MINUTE = 9 * 60 + 30
const CLOSE_MINUTE = 16 * 60

export interface SessionPrice {
  price: number
  // The close of the session before, and the change from it in percent.
  base: number | null
  change: number | null
  // The session the price belongs to, YYYY-MM-DD.
  session: string
  // True while that session is trading.
  live: boolean
}

// Weekdays 9:30 to 16:00 Eastern. Market holidays are not known yet.
export function inRegularHours(now: number): boolean {
  const { date, minute } = easternParts(now)
  const day = weekday(date)
  return day !== 0 && day !== 6 && minute >= OPEN_MINUTE && minute < CLOSE_MINUTE
}

const percent = (price: number, base: number | null | undefined): number | null =>
  base ? ((price - base) / base) * 100 : null

const priced = (
  price: number,
  base: number | null | undefined,
  session: string,
  live: boolean
): SessionPrice => ({ price, base: base ?? null, change: percent(price, base), session, live })

// From daily bars, oldest first: the close of the last session before `date`.
export const closeBeforeIn =
  (bars: readonly Bar[]) =>
  (date: string): number | null =>
    bars.findLast((bar) => timeToDate(bar.time) < date)?.close ?? null

// `closeBefore(date)` is the close of the last session before that date, from daily history;
// it is needed after the stream has moved on to the next day.
export function sessionPrice(
  quote: Quote | undefined,
  now: number,
  closeBefore: (date: string) => number | null
): SessionPrice | null {
  if (!quote) return null
  const today = easternParts(now).date
  const { last, lastDate, prevClose, prevCloseDate, dayClose } = quote

  // A quote without dates (the synthetic feed, or a symbol the stream does not date) is taken
  // as it comes.
  if (last !== null && (!lastDate || (inRegularHours(now) && lastDate === today))) {
    return priced(last, prevClose, today, true)
  }
  // Some time after the close DXLink starts the next day, which then holds that day's pre-market
  // until it opens: its previous close is the latest session's own close, and the change has to
  // be measured from the close before it.
  const notOpened =
    !!lastDate &&
    (lastDate > today || (lastDate === today && easternParts(now).minute < OPEN_MINUTE))
  if (notOpened && prevCloseDate && prevClose !== null) {
    return priced(prevClose, closeBefore(prevCloseDate), prevCloseDate, false)
  }
  // Closed but not yet moved on: the session's official close, else its last regular trade.
  const close = dayClose ?? last
  if (close === null || !lastDate) return null
  return priced(close, prevClose, lastDate, false)
}
