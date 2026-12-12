import type { Position, Quote } from '../../../shared/broker'

// The Positions panel's arithmetic, kept apart from the panel so it can be tested.

// The middle of the market, else the last trade, else the broker's mark from the last read.
// The middle comes first because an option's last trade can be days old; a far out-of-the-money
// option often has no bid, so a zero bid still counts.
export function livePrice(quote: Quote | undefined, mark: number | null): number | null {
  if (quote) {
    const { bid, ask, last } = quote
    if (bid !== null && ask !== null && bid >= 0 && ask > 0 && ask >= bid) return (bid + ask) / 2
    if (last !== null && last > 0) return last
  }
  return mark
}

export interface Figures {
  // Dollars for the whole position.
  dayPnl: number | null
  totalPnl: number | null
  // Total P/L as a percentage of what was paid, or received for a short.
  returnPct: number | null
}

export function positionFigures(position: Position, price: number | null): Figures {
  // Signed, so a short gains as the price falls; the multiplier turns an option's per-share
  // prices into dollars per contract.
  const units = position.quantity * position.multiplier
  const basis = position.averageOpenPrice
  const close = position.closePrice
  // A zero average open price means the broker sent none, not that the position was free.
  const totalPnl = price === null || !basis ? null : (price - basis) * units
  return {
    dayPnl: price === null || close === null ? null : (price - close) * units,
    totalPnl,
    returnPct: totalPnl === null ? null : (totalPnl / Math.abs(basis * units)) * 100
  }
}

export interface OptionContract {
  root: string
  // YYYY-MM-DD.
  expiration: string
  right: 'C' | 'P'
  strike: number
}

// An OCC option symbol, such as `SPY   270618C00600000`: a root padded to six characters, the
// expiration as YYMMDD, C or P, and the strike times 1000 in eight digits.
export function parseOcc(symbol: string): OptionContract | null {
  const match = /^(.{1,6}?)\s*(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/.exec(symbol)
  if (!match) return null
  const [, root, yy, mm, dd, right, strike] = match
  return {
    root: root.trim(),
    expiration: `20${yy}-${mm}-${dd}`,
    right: right as 'C' | 'P',
    strike: Number(strike) / 1000
  }
}

// Options grouped under their underlying, after its stock; then by symbol.
export function sortPositions(positions: readonly Position[]): Position[] {
  return [...positions].sort(
    (a, b) =>
      a.underlying.localeCompare(b.underlying) ||
      Number(a.symbol !== a.underlying) - Number(b.symbol !== b.underlying) ||
      a.symbol.localeCompare(b.symbol)
  )
}
