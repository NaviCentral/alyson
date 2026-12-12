import type { Account, Balance, Position } from '../../shared/broker'

// Made-up accounts, balances and positions for --synthetic-feed. Stream P fills in the balances
// and positions.

export const SYNTHETIC_ACCOUNTS: Account[] = [
  { number: 'SYNTH0001', name: 'Synthetic', suffix: '0001', type: 'Individual', margin: true }
]

export function syntheticBalances(account: string): Balance {
  return {
    account,
    netLiquidatingValue: null,
    cash: null,
    equityBuyingPower: null,
    derivativeBuyingPower: null,
    updatedAt: null
  }
}

export function syntheticPositions(account: string): Position[] {
  void account
  return []
}
