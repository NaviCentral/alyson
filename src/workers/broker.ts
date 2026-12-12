import type { BrokerEvent, BrokerMethods, BrokerStatus } from '../shared/broker'
import { AlertEngine } from './alerts'
import type { FeedEvents, MarketFeed } from './feed'
import { emit, serve } from './serve'
import { syntheticChain } from './synthetic/chain'
import { SyntheticFeed } from './synthetic/feed'
import { SYNTHETIC_ACCOUNTS, syntheticBalances, syntheticPositions } from './synthetic/portfolio'
import { readChain } from './tastytrade/chains'
import { createFeed } from './tastytrade/feed'
import { readBalances, readPositions } from './tastytrade/portfolio'
import { TastytradeSession } from './tastytrade/session'

// The broker utility process: the Tastytrade session and its market data stream, kept apart
// from the database and Claude so a slow query can never hold up a quote.

const version = process.argv[2] ?? '0'
// Development and capture mode only: made-up data instead of Tastytrade.
const synthetic = process.argv.includes('--synthetic-feed')

const alerts = new AlertEngine()

// Production, read-only by the owner's decision (docs/PLAN.md, Brokers): the OAuth client
// entered here has only the `read` scope, so nothing in this process can place an order.
const session = new TastytradeSession('production', `alyson/${version}`, () => publish())
const events: FeedEvents = {
  tick: (quote) => {
    for (const firing of alerts.onQuote(quote)) emit<BrokerEvent>({ event: 'alert', firing })
  },
  batch: (batch) => emit<BrokerEvent>({ event: 'market', batch }),
  state: () => publish()
}
const feed: MarketFeed = synthetic ? new SyntheticFeed(events) : createFeed(session, events)

function status(): BrokerStatus {
  return {
    broker: 'tastytrade',
    environment: session.environment,
    session: synthetic ? { state: 'connected' } : session.state,
    stream: feed.state,
    accounts: synthetic ? SYNTHETIC_ACCOUNTS : session.accounts,
    synthetic
  }
}

let sessionState = session.state
function publish(): void {
  if (session.state !== sessionState) {
    sessionState = session.state
    feed.sessionChanged()
  }
  emit<BrokerEvent>({ event: 'status', status: status() })
}

const account = (number: string): string => {
  if (!status().accounts.some((a) => a.number === number)) throw new Error('No such account')
  return number
}

serve<BrokerMethods>({
  verify: (credentials) => session.verify(credentials),
  connect: (credentials) => session.connect(credentials),
  status,
  balances: (number) =>
    synthetic
      ? syntheticBalances(account(number))
      : session.run((client) => readBalances(client, account(number))),
  positions: (number) =>
    synthetic
      ? syntheticPositions(account(number))
      : session.run((client) => readPositions(client, account(number))),
  chain: (symbol) =>
    synthetic ? syntheticChain(symbol) : session.run((client) => readChain(client, symbol)),
  setSubscriptions: (subscriptions) => feed.setSubscriptions(subscriptions),
  candles: (key) => feed.candles(key),
  latest: (keys) => feed.latest(keys),
  setAlertRules: (rules) => alerts.setRules(rules)
})
