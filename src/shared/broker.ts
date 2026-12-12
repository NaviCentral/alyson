import type { AlertFiring, AlertRule } from './alerts'
import type { Bar } from './chart'

// Every broker sits behind these types. Phase 2 has one, Tastytrade, read-only on production.

export type BrokerId = 'tastytrade'

export type Environment = 'production' | 'sandbox'

// One connection's progress. 'rejected' waits for the user: Tastytrade blocks an address for
// hours after repeated failed logins, so rejected credentials are never retried on their own.
export type LinkState =
  | { state: 'off' }
  | { state: 'connecting' }
  | { state: 'connected' }
  | { state: 'retrying'; message: string }
  | { state: 'rejected'; message: string }

export interface Account {
  // The broker's account number, kept in memory only: never saved, logged or exported.
  number: string
  // Shown in place of the number: the nickname, or else the account type.
  name: string
  // The number's last four characters, to tell accounts apart on screen.
  suffix: string
  type: string
  margin: boolean
}

export interface BrokerStatus {
  broker: BrokerId
  environment: Environment
  // Signing in and reading accounts over REST.
  session: LinkState
  // The streaming market data connection.
  stream: LinkState
  accounts: Account[]
  // Made-up data from the development feed (--synthetic-feed), never a real market.
  synthetic: boolean
}

export interface Balance {
  account: string
  netLiquidatingValue: number | null
  cash: number | null
  equityBuyingPower: number | null
  derivativeBuyingPower: number | null
  // Milliseconds since the epoch.
  updatedAt: number | null
}

export interface Position {
  account: string
  // The broker's symbol: the ticker for stocks, the OCC symbol for options.
  symbol: string
  // The market data symbol, for a live mark from the stream.
  streamerSymbol: string | null
  underlying: string
  // As the broker names it, for example 'Equity' or 'Equity Option'.
  instrumentType: string
  // Negative when short.
  quantity: number
  multiplier: number
  averageOpenPrice: number
  // The base for the day's profit and loss: the previous close for what was held overnight,
  // the opening price for what was opened today.
  closePrice: number | null
  // The broker's mark when the positions were read.
  mark: number | null
}

export interface OptionStrike {
  strike: number
  call: string
  put: string
  callStreamer: string
  putStreamer: string
}

export interface OptionExpiration {
  // YYYY-MM-DD.
  date: string
  daysToExpiration: number
  // For example 'Regular', 'Weekly', 'Quarterly'.
  type: string
  // 'AM' or 'PM'.
  settlement: string
  strikes: OptionStrike[]
}

export interface OptionChain {
  underlying: string
  multiplier: number
  expirations: OptionExpiration[]
}

// The latest of each streamed field for one symbol. Times are milliseconds since the epoch.
export interface Quote {
  symbol: string
  bid: number | null
  ask: number | null
  bidSize: number | null
  askSize: number | null
  // The latest trade in any session: pre-market, regular, after hours or overnight.
  last: number | null
  lastSize: number | null
  // When that trade happened, and whether the source flags it as outside regular hours; absent
  // when the source does not say.
  lastTime?: number | null
  lastExtended?: boolean | null
  dayVolume: number | null
  dayOpen: number | null
  dayHigh: number | null
  dayLow: number | null
  prevClose: number | null
  // The session's official close, once it has one.
  dayClose?: number | null
  // Sessions as YYYY-MM-DD: the one the day's open, range and close belong to, and the one
  // prevClose closed. After the close the stream starts the next day, so prevClose can be the
  // latest session's own close rather than the one before it.
  dayDate?: string | null
  prevCloseDate?: string | null
  // When this quote last changed.
  time: number
}

export interface Greeks {
  symbol: string
  // The model's theoretical price.
  price: number | null
  // Implied volatility as a fraction: 0.25 is 25%.
  volatility: number | null
  delta: number | null
  gamma: number | null
  theta: number | null
  vega: number | null
  rho: number | null
  time: number
}

export const CANDLE_PERIODS = ['1m', '5m', '15m', '30m', '1h', '1d'] as const
export type CandlePeriod = (typeof CANDLE_PERIODS)[number]

export type Subscription =
  | { kind: 'quote'; symbol: string }
  | { kind: 'greeks'; symbol: string }
  // Bars from `from` (milliseconds) up to now, then kept up to date.
  | { kind: 'candles'; symbol: string; period: CandlePeriod; from: number }

export function subscriptionKey(s: Subscription): string {
  return s.kind === 'candles'
    ? `candles:${s.symbol}{=${s.period}}@${s.from}`
    : `${s.kind}:${s.symbol}`
}

export interface CandleUpdate {
  // The subscription's key.
  key: string
  // Oldest first, with `time` in seconds like every Bar. New or changed bars only, unless
  // `snapshot`, when they replace everything held.
  bars: Bar[]
  snapshot: boolean
  // True once the history up to now has arrived.
  complete: boolean
}

// What changed since the last batch. Batches are sent a few times a second, not per tick.
export interface MarketBatch {
  quotes: Quote[]
  greeks: Greeks[]
  candles: CandleUpdate[]
}

export interface Credentials {
  clientSecret: string
  refreshToken: string
}

export interface CredentialsResult {
  saved: boolean
  error?: string
}

export interface BrokerApi {
  status(): Promise<BrokerStatus>
  onStatus(listener: (status: BrokerStatus) => void): () => void
  // Checked with the broker before they are saved. null signs out and removes them.
  setCredentials(credentials: Credentials | null): Promise<CredentialsResult>
  balances(account: string): Promise<Balance>
  positions(account: string): Promise<Position[]>
  chain(symbol: string): Promise<OptionChain>
  // The window's whole set of subscriptions, replacing the last set it sent.
  subscribe(subscriptions: Subscription[]): void
  // What is held for a candle subscription already running, for a panel that joins it.
  candles(key: string): Promise<CandleUpdate | null>
  // The latest quotes and greeks held for these subscription keys, for a window that joins
  // subscriptions already running: after hours a symbol may not change again for hours.
  latest(keys: string[]): Promise<MarketBatch>
  onMarket(listener: (batch: MarketBatch) => void): () => void
}

// The broker utility process's methods, called by the main process.
export interface BrokerMethods {
  // Signs in with these credentials and reads the accounts, without keeping anything. null if
  // they work, otherwise why not.
  verify(credentials: Credentials): string | null
  // Uses these credentials from now on; null disconnects.
  connect(credentials: Credentials | null): void
  status(): BrokerStatus
  balances(account: string): Balance
  positions(account: string): Position[]
  chain(symbol: string): OptionChain
  // Every window's subscriptions together, replacing the last set.
  setSubscriptions(subscriptions: Subscription[]): void
  candles(key: string): CandleUpdate | null
  latest(keys: string[]): MarketBatch
  // Every active alert rule, replacing the last set. The main process subscribes their symbols.
  setAlertRules(rules: AlertRule[]): void
}

export type BrokerEvent =
  | { event: 'status'; status: BrokerStatus }
  | { event: 'market'; batch: MarketBatch }
  | { event: 'alert'; firing: AlertFiring }
