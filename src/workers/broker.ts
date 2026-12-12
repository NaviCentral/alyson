import type { BrokerEvent, BrokerMethods, BrokerStatus } from '../shared/broker'
import { emit, serve } from './serve'
import { readChain } from './tastytrade/chains'
import { createFeed } from './tastytrade/feed'
import { readBalances, readPositions } from './tastytrade/portfolio'
import { TastytradeSession } from './tastytrade/session'

// The broker utility process: the Tastytrade session and its market data stream, kept apart
// from the database and Claude so a slow query can never hold up a quote.

const version = process.argv[2] ?? '0'

// Production, read-only by the owner's decision (docs/PLAN.md, Brokers): the OAuth client
// entered here has only the `read` scope, so nothing in this process can place an order.
const session = new TastytradeSession('production', `alyson/${version}`, () => publish())
const feed = createFeed(session, {
  batch: (batch) => emit<BrokerEvent>({ event: 'market', batch }),
  state: () => publish()
})

function status(): BrokerStatus {
  return {
    broker: 'tastytrade',
    environment: session.environment,
    session: session.state,
    stream: feed.state,
    accounts: session.accounts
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
  if (!session.accounts.some((a) => a.number === number)) throw new Error('No such account')
  return number
}

serve<BrokerMethods>({
  verify: (credentials) => session.verify(credentials),
  connect: (credentials) => session.connect(credentials),
  status,
  balances: (number) => session.run((client) => readBalances(client, account(number))),
  positions: (number) => session.run((client) => readPositions(client, account(number))),
  chain: (symbol) => session.run((client) => readChain(client, symbol)),
  setSubscriptions: (subscriptions) => feed.setSubscriptions(subscriptions),
  candles: (key) => feed.candles(key)
})
