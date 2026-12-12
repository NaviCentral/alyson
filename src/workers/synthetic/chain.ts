import type { OptionChain } from '../../shared/broker'

// A made-up option chain for --synthetic-feed. Stream O fills it in.
export function syntheticChain(symbol: string): OptionChain {
  return { underlying: symbol, multiplier: 100, expirations: [] }
}
