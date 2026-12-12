import { ipcMain } from 'electron'
import {
  CANDLE_PERIODS,
  subscriptionKey,
  type CandlePeriod,
  type Greeks,
  type MarketBatch,
  type Quote,
  type Subscription
} from '../shared/broker'
import type { Bar } from '../shared/chart'
import type { ResearchSendRequest } from '../shared/research'
import type { ResearchAccount } from '../shared/services'
import { brokerCall, setSubscriptionSource } from './broker'
import { toWindows } from './channels'
import { HeldSubscriptions, portfolioForResearch, scrubAccounts } from './researchData'
import { answerServices, call, onServiceEvent } from './services'
import { cleanSubscriptions } from './subscriptions'

// Longer than any question typed into the research panel.
const MAX_TEXT = 8000
// How long an answer waits for data that is not streaming yet. Quotes usually arrive within a
// second of subscribing; candle history takes longer.
const QUOTE_WAIT_MS = 4000
const CANDLE_WAIT_MS = 8000
const POLL_MS = 200
// A subscription Claude has not asked about for this long is dropped.
const IDLE_MS = 5 * 60_000
const MAX_SYMBOLS = 25
const MAX_OPTION_SYMBOLS = 60
// As a window's chain requests are checked (broker.ts).
const UNDERLYING = /^[A-Z][A-Z0-9./-]{0,11}$/

function checkSend(input: unknown): ResearchSendRequest | null {
  if (typeof input !== 'object' || input === null) return null
  const { conversationId, text } = input as Record<string, unknown>
  if (conversationId !== null && typeof conversationId !== 'string') return null
  if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT) return null
  return { conversationId, text: text.trim() }
}

const held = new HeldSubscriptions((subs) => setSubscriptionSource('research', subs))
let sweeper: NodeJS.Timeout | undefined

// Checked as a window's would be, since what Claude asks for comes from its own reading.
function hold(subscriptions: Subscription[]): string[] {
  const clean = cleanSubscriptions(subscriptions, Date.now())
  held.use(clean)
  sweeper ??= setInterval(() => {
    held.sweep(IDLE_MS)
    if (!held.size) {
      clearInterval(sweeper)
      sweeper = undefined
    }
  }, 60_000)
  return clean.map(subscriptionKey)
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor<T>(
  read: () => Promise<T>,
  done: (value: T) => boolean,
  ms: number
): Promise<T> {
  const until = Date.now() + ms
  let value = await read()
  while (!done(value) && Date.now() < until) {
    await sleep(POLL_MS)
    value = await read()
  }
  return value
}

async function streaming(): Promise<void> {
  const { stream } = await brokerCall('status')
  if (stream.state === 'off' || stream.state === 'rejected') {
    throw new Error('No market data: no broker is connected (Settings → Brokers)')
  }
}

const symbolList = (input: unknown, max: number): string[] =>
  Array.isArray(input) ? input.filter((s): s is string => typeof s === 'string').slice(0, max) : []

async function quotes(symbols: unknown): Promise<Quote[]> {
  await streaming()
  const keys = hold(symbolList(symbols, MAX_SYMBOLS).map((symbol) => ({ kind: 'quote', symbol })))
  const batch = await waitFor(
    () => brokerCall('latest', keys),
    (b: MarketBatch) => b.quotes.length >= keys.length,
    QUOTE_WAIT_MS
  )
  return batch.quotes
}

async function options(symbols: unknown): Promise<{ quotes: Quote[]; greeks: Greeks[] }> {
  await streaming()
  const list = symbolList(symbols, MAX_OPTION_SYMBOLS)
  const keys = hold(
    list.flatMap((symbol): Subscription[] => [
      { kind: 'quote', symbol },
      { kind: 'greeks', symbol }
    ])
  )
  const batch = await waitFor(
    () => brokerCall('latest', keys),
    (b: MarketBatch) => b.quotes.length + b.greeks.length >= keys.length,
    QUOTE_WAIT_MS
  )
  return { quotes: batch.quotes, greeks: batch.greeks }
}

async function candles(
  symbol: unknown,
  period: unknown,
  from: unknown
): Promise<{ bars: Bar[]; complete: boolean }> {
  await streaming()
  if (!CANDLE_PERIODS.includes(period as CandlePeriod)) throw new Error('Not a bar period')
  const [key] = hold([
    { kind: 'candles', symbol: String(symbol), period: period as CandlePeriod, from: Number(from) }
  ])
  if (!key) throw new Error('Not a symbol, or a start time too far back')
  const got = await waitFor(
    () => brokerCall('candles', key),
    (c) => c?.complete === true,
    CANDLE_WAIT_MS
  )
  return { bars: got?.bars ?? [], complete: got?.complete ?? false }
}

async function portfolio(): Promise<ResearchAccount[]> {
  const { accounts } = await brokerCall('status')
  if (!accounts.length) throw new Error('No accounts: no broker is connected (Settings → Brokers)')
  try {
    const read = await Promise.all(
      accounts.map(async (a) => {
        const [balance, positions] = await Promise.all([
          brokerCall('balances', a.number).catch(() => null),
          brokerCall('positions', a.number)
        ])
        return { balance, positions }
      })
    )
    return portfolioForResearch(accounts, read)
  } catch (error) {
    // Only the message crosses to the services process (worker.ts), so the cause stays here.
    throw new Error(
      scrubAccounts(error instanceof Error ? error.message : String(error), accounts),
      { cause: error }
    )
  }
}

export function startResearch(): void {
  onServiceEvent((event) => {
    if (event.event === 'research') toWindows('research:update', event.update)
  })
  answerServices({
    quotes,
    chain: (symbol) => {
      if (typeof symbol !== 'string' || !UNDERLYING.test(symbol)) throw new Error('Not a symbol')
      return brokerCall('chain', symbol)
    },
    options,
    candles,
    portfolio
  })

  ipcMain.handle('research:conversations', () => call('researchConversations'))
  ipcMain.handle('research:messages', (_, id: unknown) =>
    typeof id === 'string' ? call('researchMessages', id) : []
  )
  ipcMain.handle('research:send', (_, input: unknown) => {
    const request = checkSend(input)
    if (!request) throw new Error('Nothing to send')
    return call('researchSend', request)
  })
  ipcMain.handle('research:cancel', (_, id: unknown) =>
    typeof id === 'string' ? call('researchCancel', id) : undefined
  )
  ipcMain.handle('research:remove', (_, id: unknown) =>
    typeof id === 'string' ? call('researchDelete', id) : call('researchConversations')
  )
}
