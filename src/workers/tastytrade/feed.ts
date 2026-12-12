import { IdleFeed, type FeedEvents, type MarketFeed } from '../feed'
import type { TastytradeSession } from './session'

// Tastytrade's market data over DXLink. Stream Q builds it; until then nothing streams.
export function createFeed(session: TastytradeSession, events: FeedEvents): MarketFeed {
  void session
  void events
  return new IdleFeed()
}
