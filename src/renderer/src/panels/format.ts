import { dateToTime } from '../../../shared/market'
import { SESSION_NAMES, tradingSession, type SessionPrice } from '../../../shared/quotes'

const decimals = (digits: number): Intl.NumberFormat =>
  new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })

const TWO = decimals(2)
const FOUR = decimals(4)

export const formatPrice = (n: number): string => (Math.abs(n) < 1 ? FOUR : TWO).format(n)

export const formatSigned = (n: number): string => (n < 0 ? '−' : '+') + TWO.format(Math.abs(n))

export function formatVolume(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)} B`
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)} K`
  return String(Math.round(n))
}

// Daily bar times are the session date at 00:00 UTC.
export const formatSession = (time: number): string =>
  new Date(time * 1000).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  })

export const percentChange = (now: number, before: number): number => (now / before - 1) * 100

const TRADE_TIME = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23'
})

// The hover text for a streamed price: when it traded, in which session, and what its change is
// measured from.
export function describeTrade({ time, session, base, baseDate }: SessionPrice): string {
  // A trade done in one session and reported in another, as tradeSession counts it.
  const reported = time !== null && session !== 'regular' && session !== tradingSession(time)
  const name = session ? SESSION_NAMES[session].toLowerCase() : 'outside the trading sessions'
  const when =
    time === null
      ? 'The stream does not say when this traded'
      : `Last trade ${TRADE_TIME.format(time)} ET, ${reported ? 'reported ' : ''}${name}`
  const from =
    base === null
      ? null
      : `Change from the ${baseDate ? formatSession(dateToTime(baseDate)) : 'previous'} close of ${formatPrice(base)}`
  return [when, from].filter(Boolean).join('\n')
}
