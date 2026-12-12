import type { Account, Balance, Position } from '../../shared/broker'
import { startPrice } from './feed'

// Made-up accounts, balances and positions for --synthetic-feed. Prices sit near where the
// synthetic feed starts each symbol, so the profit and loss shown stays plausible.

export const SYNTHETIC_ACCOUNTS: Account[] = [
  { number: 'SYNTH0001', name: 'Synthetic', suffix: '0001', type: 'Individual', margin: true },
  { number: 'SYNTH0002', name: 'Roth IRA', suffix: '0002', type: 'Roth IRA', margin: false }
]

interface Holding {
  symbol: string
  streamerSymbol: string
  underlying: string
  option: boolean
  quantity: number
  // The average open price as a fraction of the starting price.
  paid: number
}

const HOLDINGS: Record<string, Holding[]> = {
  SYNTH0001: [
    {
      symbol: 'AAPL',
      streamerSymbol: 'AAPL',
      underlying: 'AAPL',
      option: false,
      quantity: 100,
      paid: 0.92
    },
    {
      symbol: 'TSLA',
      streamerSymbol: 'TSLA',
      underlying: 'TSLA',
      option: false,
      quantity: -40,
      paid: 1.06
    },
    {
      symbol: 'SPY   270618C00600000',
      streamerSymbol: '.SPY270618C600',
      underlying: 'SPY',
      option: true,
      quantity: 3,
      paid: 0.8
    },
    {
      symbol: 'QQQ   270618P00450000',
      streamerSymbol: '.QQQ270618P450',
      underlying: 'QQQ',
      option: true,
      quantity: -2,
      paid: 1.25
    }
  ],
  SYNTH0002: [
    {
      symbol: 'VTI',
      streamerSymbol: 'VTI',
      underlying: 'VTI',
      option: false,
      quantity: 60,
      paid: 0.85
    }
  ]
}

const CASH: Record<string, number> = { SYNTH0001: 41_250, SYNTH0002: 12_800 }

const cents = (n: number): number => Math.round(n * 100) / 100

export function syntheticPositions(account: string): Position[] {
  return (HOLDINGS[account] ?? []).map((h) => {
    const price = startPrice(h.streamerSymbol)
    return {
      account,
      symbol: h.symbol,
      streamerSymbol: h.streamerSymbol,
      underlying: h.underlying,
      instrumentType: h.option ? 'Equity Option' : 'Equity',
      quantity: h.quantity,
      multiplier: h.option ? 100 : 1,
      averageOpenPrice: cents(price * h.paid),
      // The synthetic feed's previous close.
      closePrice: cents(price * 0.995),
      mark: cents(price)
    }
  })
}

export function syntheticBalances(account: string): Balance {
  const cash = CASH[account] ?? 0
  const value = syntheticPositions(account).reduce(
    (sum, p) => sum + (p.mark ?? 0) * p.quantity * p.multiplier,
    0
  )
  const margin = SYNTHETIC_ACCOUNTS.find((a) => a.number === account)?.margin ?? false
  const buyingPower = margin ? cash * 2 : cash
  return {
    account,
    netLiquidatingValue: cents(cash + value),
    cash,
    equityBuyingPower: cents(buyingPower),
    derivativeBuyingPower: cents(margin ? buyingPower / 2 : cash),
    updatedAt: Date.now()
  }
}
