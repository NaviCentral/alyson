import type { OptionChain, OptionExpiration, OptionStrike } from '../../shared/broker'
import { addDays, easternParts, weekday } from '../../shared/market'
import { streamerSymbol } from '../tastytrade/chains'
import { basePrice } from './feed'

// A made-up option chain for --synthetic-feed: Fridays for the next six weeks and the next
// monthly expirations, with strikes around the price the synthetic feed starts the symbol at.

const WEEKS = 6
const MONTHS = 3
const STRIKES_EACH_SIDE = 30
const DAY_MS = 86_400_000

// Roughly how far apart listed US equity option strikes are.
const spacing = (price: number): number =>
  price < 25 ? 0.5 : price < 100 ? 1 : price < 250 ? 2.5 : 5

const fridayFrom = (date: string): string => addDays(date, (5 - weekday(date) + 7) % 7)

function occSymbol(root: string, date: string, side: 'C' | 'P', strike: number): string {
  const expiry = date.slice(2).replaceAll('-', '')
  return `${root.padEnd(6)}${expiry}${side}${String(Math.round(strike * 1000)).padStart(8, '0')}`
}

function strikes(symbol: string, date: string): OptionStrike[] {
  const step = spacing(basePrice(symbol))
  const centre = Math.round(basePrice(symbol) / step) * step
  const list: OptionStrike[] = []
  for (let i = -STRIKES_EACH_SIDE; i <= STRIKES_EACH_SIDE; i++) {
    const strike = Math.round((centre + i * step) * 100) / 100
    if (strike <= 0) continue
    const call = occSymbol(symbol, date, 'C', strike)
    const put = occSymbol(symbol, date, 'P', strike)
    list.push({
      strike,
      call,
      put,
      callStreamer: streamerSymbol(call)!,
      putStreamer: streamerSymbol(put)!
    })
  }
  return list
}

export function syntheticChain(symbol: string): OptionChain {
  // Option roots are letters, six at most. Other symbols have no options here, which also lets
  // capture mode show the panel's empty state (for example BRK.B).
  if (!/^[A-Z]{1,6}$/.test(symbol)) return { underlying: symbol, multiplier: 100, expirations: [] }

  const today = easternParts(Date.now()).date
  const monthly = new Set<string>()
  for (let m = 0; monthly.size < MONTHS; m++) {
    const first = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 + m))
    const third = addDays(fridayFrom(first.toISOString().slice(0, 10)), 14)
    if (third >= today) monthly.add(third)
  }
  const weekly = Array.from({ length: WEEKS }, (_, w) => addDays(fridayFrom(today), 7 * w))
  const dates = [...new Set([...weekly, ...monthly])].sort()

  const expirations = dates.map((date): OptionExpiration => ({
    date,
    daysToExpiration: Math.round((Date.parse(date) - Date.parse(today)) / DAY_MS),
    type: monthly.has(date) ? 'Regular' : 'Weekly',
    settlement: 'PM',
    strikes: strikes(symbol, date)
  }))
  return { underlying: symbol, multiplier: 100, expirations }
}
