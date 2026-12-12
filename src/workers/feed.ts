import type { CandleUpdate, LinkState, MarketBatch, Quote, Subscription } from '../shared/broker'

// A broker's streaming market data, behind one interface for every broker.
export interface MarketFeed {
  readonly state: LinkState
  // Every window's subscriptions together. The feed subscribes to what is new, drops what is
  // gone, and keeps the rest without asking for it again.
  setSubscriptions(subscriptions: Subscription[]): void
  // Everything held for a candle subscription, or null if it is not running.
  candles(key: string): CandleUpdate | null
  // The latest quotes and greeks held for these subscription keys ('quote:SPY', 'greeks:…').
  latest(keys: readonly string[]): MarketBatch
  // The session signed in or out; the feed connects or disconnects to match.
  sessionChanged(): void
}

export interface FeedEvents {
  // Every quote as it changes, before batching, for the alert engine. Called often: keep it cheap.
  tick(quote: Quote): void
  // At most a few times a second, with what changed since the last batch.
  batch(batch: MarketBatch): void
  // The feed's state changed.
  state(): void
}

// Holds subscriptions without streaming anything, until a broker's feed replaces it.
export class IdleFeed implements MarketFeed {
  readonly state: LinkState = { state: 'off' }
  setSubscriptions(): void {
    // Nothing streams, so there is nothing to subscribe to.
  }
  candles(): CandleUpdate | null {
    return null
  }
  latest(): MarketBatch {
    return { quotes: [], greeks: [], candles: [] }
  }
  sessionChanged(): void {
    // Nothing to connect.
  }
}
