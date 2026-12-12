import { appendFileSync } from 'node:fs'
import {
  subscriptionKey,
  type CandleUpdate,
  type Greeks,
  type LinkState,
  type MarketBatch,
  type Quote,
  type Subscription
} from '../../shared/broker'
import type { Bar } from '../../shared/chart'
import type { FeedEvents, MarketFeed } from '../feed'
import type { TastytradeClient } from './client'
import {
  AGGREGATION_PERIOD,
  candleSymbol,
  decodeFeedData,
  entryKey,
  EVENT_FIELDS,
  FEED_CHANNEL,
  KEEPALIVE_TIMEOUT,
  mergeQuote,
  normalizeCandleSymbol,
  PROTOCOL_VERSION,
  toGreeks,
  type FeedEvent,
  type StreamEntry
} from './dxlink'
import { CandleSeries, toCandleEvent } from './dxlinkCandles'
import { describe, type TastytradeSession } from './session'

// Tastytrade's market data over DXLink: one websocket, one feed channel, and every window's
// subscriptions merged onto it.

// DXLink drops a client that is silent for its keepalive timeout (60 s); Tastytrade asks for a
// keepalive about every 30 s.
const KEEPALIVE_MS = 30_000
const SILENCE_MS = KEEPALIVE_TIMEOUT * 1000
const HANDSHAKE_MS = 20_000
const BATCH_MS = 250
// Waits before reconnecting: from a second, doubling up to five minutes, each cut to between
// half and all of that at random so reconnects do not line up. A connection has to last a
// minute before the waits start again from the shortest, so a server that accepts and then
// drops at once is not hammered.
const RETRY_FIRST_MS = 1_000
const RETRY_MAX_MS = 300_000
const STABLE_MS = 60_000
// Quote tokens last 24 hours (reference/accounts-and-customers/getApiQuoteTokens.md). A new one
// is fetched an hour before the old one runs out, or a quarter of its life if that is shorter.
const TOKEN_LIFETIME_MS = 24 * 3_600_000
const TOKEN_MARGIN_MS = 3_600_000
const TOKEN_RETRY_MS = 60_000
// Tastytrade's limits per connection (docs/guides/rate-limits-and-backoff.md). Going over fails
// rather than throttles.
const MAX_CANDLES = 100
const MAX_SUBSCRIPTIONS = 25_000
const CHUNK = 1_000

const OFF: LinkState = { state: 'off' }

export interface SocketHandlers {
  open(): void
  message(text: string): void
  close(reason: string): void
}

export interface SocketHandle {
  send(text: string): void
  close(): void
}

export type OpenSocket = (url: string, on: SocketHandlers) => SocketHandle

export function openWebSocket(url: string, on: SocketHandlers): SocketHandle {
  const socket = new WebSocket(url)
  socket.onopen = () => on.open()
  socket.onmessage = (event) => {
    if (typeof event.data === 'string') on.message(event.data)
  }
  // An error is always followed by close, which ends the connection once.
  socket.onclose = (event) => on.close(event.reason)
  return { send: (text) => socket.send(text), close: () => socket.close() }
}

export interface FeedDeps {
  openSocket: OpenSocket
  now(): number
  random(): number
  setTimer(run: () => void, ms: number): unknown
  clearTimer(timer: unknown): void
  // Keeps raw stream messages for checking what the server sends.
  log?(entries: object[]): void
}

// The events written to the feed log. Quotes and candles are left out: they are many, and what
// the server sends for them shows on screen.
const LOGGED_EVENTS = new Set(['Trade', 'TradeETH', 'Summary'])

// ALYSON_FEED_LOG names a file to append the server's field confirmation and the logged events
// to, one JSON object a line. Market data only: the token never passes through here.
function fileLog(file: string | undefined): FeedDeps['log'] {
  if (!file) return undefined
  return (entries) => {
    try {
      appendFileSync(file, entries.map((entry) => `${JSON.stringify(entry)}\n`).join(''))
    } catch (error) {
      console.warn(`Could not write the feed log: ${describe(error)}`)
    }
  }
}

const defaultDeps: FeedDeps = {
  openSocket: openWebSocket,
  now: Date.now,
  random: Math.random,
  setTimer: (run, ms) => setTimeout(run, ms),
  clearTimer: (timer) => clearTimeout(timer as NodeJS.Timeout | undefined),
  log: fileLog(process.env.ALYSON_FEED_LOG)
}

export type FeedSession = Pick<TastytradeSession, 'state' | 'run'>

interface QuoteToken {
  value: string
  url: string
  refreshAt: number
}

// GET /api-quote-tokens (openapi/accounts-and-customers.yaml, QuoteStreamerTokenAuthResult).
interface QuoteTokenData {
  token?: string
  'dxlink-url'?: string
  'expires-at'?: string
}

async function readQuoteToken(client: TastytradeClient, now: () => number): Promise<QuoteToken> {
  const data = await client.get<QuoteTokenData>('/api-quote-tokens')
  const value = data?.token
  const url = data?.['dxlink-url']
  if (!value || !url) throw new Error('Tastytrade sent no market data token')
  client.hide(value)
  const issued = now()
  const expires = Date.parse(data['expires-at'] ?? '')
  const lifetime = (expires > issued ? expires : issued + TOKEN_LIFETIME_MS) - issued
  return { value, url, refreshAt: issued + lifetime - Math.min(TOKEN_MARGIN_MS, lifetime / 4) }
}

interface Connection {
  socket: SocketHandle | null
  token: string
  authSent: boolean
  authorized: boolean
  channelOpen: boolean
  connectedAt: number | null
  lastHeard: number
  // The server's last ERROR, given as the reason if it then closes the connection.
  lastError: string | null
  fields: Record<string, readonly string[]>
  handshake: unknown
  keepalive: unknown
}

// One candle symbol on the stream, shared by every subscription for that symbol and period.
interface CandleStream {
  series: CandleSeries
  // The earliest start any of its subscriptions asked for, in milliseconds.
  fromTime: number
  keys: Set<string>
}

interface CandleKey {
  stream: string
  from: number
  complete: boolean
}

export class TastytradeFeed implements MarketFeed {
  private link: LinkState = OFF
  private running = false
  // Bumped whenever the feed starts or stops, so an answer for an older run is ignored.
  private generation = 0
  private attempt = 0
  private conn: Connection | null = null
  private retryTimer: unknown = null
  private token: QuoteToken | null = null
  private fetching: Promise<QuoteToken> | null = null
  private refreshTimer: unknown = null

  // What the stream should carry, and what the open channel has been told to carry.
  private wanted = new Map<string, StreamEntry>()
  private sent = new Map<string, StreamEntry>()
  private readonly streams = new Map<string, CandleStream>()
  private readonly candleKeys = new Map<string, CandleKey>()
  private readonly quotes = new Map<string, Quote>()
  private readonly greeks = new Map<string, Greeks>()

  private pendingQuotes = new Map<string, Quote>()
  private pendingGreeks = new Map<string, Greeks>()
  private pendingCandles = new Map<string, { replace: boolean; bars: Map<number, Bar> }>()
  // Candle subscriptions left out because the stream's limit was reached.
  private pendingDropped = new Set<string>()
  private batchTimer: unknown = null
  private lastBatch = -Infinity

  constructor(
    private readonly session: FeedSession,
    private readonly events: FeedEvents,
    private readonly deps: FeedDeps = defaultDeps
  ) {}

  get state(): LinkState {
    return this.link
  }

  sessionChanged(): void {
    const connected = this.session.state.state === 'connected'
    if (connected === this.running) return
    this.running = connected
    this.generation++
    this.attempt = 0
    this.close()
    this.deps.clearTimer(this.refreshTimer)
    this.fetching = null
    if (connected) {
      this.setLink({ state: 'connecting' })
      void this.connect()
    } else {
      // The next sign-in may be another customer's.
      this.token = null
      this.setLink(OFF)
    }
  }

  setSubscriptions(subscriptions: Subscription[]): void {
    this.plan(subscriptions)
    if (this.conn?.channelOpen) this.sendSubscriptions(this.conn, false)
    this.scheduleBatch()
  }

  latest(keys: readonly string[]): MarketBatch {
    const batch: MarketBatch = { quotes: [], greeks: [], candles: [] }
    for (const key of keys) {
      const [kind, symbol] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)]
      const quote = kind === 'quote' ? this.quotes.get(symbol) : undefined
      const greeks = kind === 'greeks' ? this.greeks.get(symbol) : undefined
      if (quote) batch.quotes.push(quote)
      if (greeks) batch.greeks.push(greeks)
    }
    return batch
  }

  candles(key: string): CandleUpdate | null {
    const info = this.candleKeys.get(key)
    const stream = info && this.streams.get(info.stream)
    if (!info || !stream) return null
    return { key, bars: stream.series.since(info.from), snapshot: true, complete: info.complete }
  }

  // Works out what the stream should carry. A quote needs Quote, Trade, TradeETH and Summary;
  // greeks need Greeks, and Quote for an option's bid and ask. A symbol wanted both ways is
  // subscribed once.
  private plan(subscriptions: Subscription[]): void {
    const wanted = new Map<string, StreamEntry>()
    const want = (type: string, symbol: string, fromTime?: number): void => {
      const key = entryKey(type, symbol)
      if (wanted.has(key) || wanted.size >= MAX_SUBSCRIPTIONS) return
      wanted.set(key, fromTime === undefined ? { type, symbol } : { type, symbol, fromTime })
    }

    const asked = new Map<string, { from: number; keys: Map<string, number> }>()
    for (const s of subscriptions) {
      if (s.kind !== 'candles') continue
      const name = candleSymbol(s.symbol, s.period)
      const entry = asked.get(name) ?? { from: s.from, keys: new Map() }
      entry.from = Math.min(entry.from, s.from)
      entry.keys.set(subscriptionKey(s), s.from)
      asked.set(name, entry)
    }
    // Over the limit, series already streaming are kept first, so none is torn down for a
    // newcomer. What is left out gets an empty, complete series instead of loading for ever.
    const names = [...asked.keys()].sort(
      (a, b) => Number(this.streams.has(b)) - Number(this.streams.has(a))
    )
    const kept = new Set(names.slice(0, MAX_CANDLES))
    if (names.length > kept.size) {
      console.warn(
        `Tastytrade streams at most ${MAX_CANDLES} candle series; ${names.length - kept.size} left out`
      )
      for (const name of names.slice(MAX_CANDLES)) {
        for (const key of asked.get(name)!.keys.keys()) this.pendingDropped.add(key)
      }
    }
    for (const name of this.streams.keys()) if (!kept.has(name)) this.streams.delete(name)
    for (const [key, info] of this.candleKeys) {
      if (!asked.get(info.stream)?.keys.has(key) || !kept.has(info.stream)) {
        this.candleKeys.delete(key)
        this.pendingCandles.delete(key)
      }
    }
    for (const name of kept) {
      const { from, keys } = asked.get(name)!
      let stream = this.streams.get(name)
      if (!stream) {
        stream = { series: new CandleSeries(), fromTime: from, keys: new Set() }
        this.streams.set(name, stream)
      }
      const heldFrom = stream.fromTime
      // Asking again from an earlier time brings a new snapshot with the older bars.
      stream.fromTime = Math.min(heldFrom, from)
      stream.keys = new Set(keys.keys())
      for (const [key, keyFrom] of keys) {
        this.pendingDropped.delete(key)
        if (this.candleKeys.has(key)) continue
        const complete = stream.series.complete && keyFrom >= heldFrom
        this.candleKeys.set(key, { stream: name, from: keyFrom, complete })
        if (complete || stream.series.all().length) this.markCandles(key, true)
      }
      want('Candle', name, stream.fromTime)
    }

    for (const s of subscriptions) {
      if (s.kind === 'quote') {
        want('Quote', s.symbol)
        want('Trade', s.symbol)
        want('TradeETH', s.symbol)
        want('Summary', s.symbol)
      } else if (s.kind === 'greeks') {
        want('Greeks', s.symbol)
        want('Quote', s.symbol)
      }
    }
    for (const symbol of this.quotes.keys()) {
      if (!wanted.has(entryKey('Quote', symbol))) this.quotes.delete(symbol)
    }
    for (const symbol of this.greeks.keys()) {
      if (!wanted.has(entryKey('Greeks', symbol))) this.greeks.delete(symbol)
    }
    this.wanted = wanted
  }

  // The difference from what the channel carries, as `remove` and `add`; everything after a
  // reconnect. A candle asked for from a new time is added again, which replaces it.
  private sendSubscriptions(conn: Connection, reset: boolean): void {
    const remove = [...this.sent].filter(([key]) => !this.wanted.has(key)).map(([, e]) => e)
    const add = [...this.wanted]
      .filter(([key, e]) => !this.sent.has(key) || this.sent.get(key)!.fromTime !== e.fromTime)
      .map(([, e]) => e)
    const send = (part: object): void =>
      this.send(conn, { type: 'FEED_SUBSCRIPTION', channel: FEED_CHANNEL, ...part })
    for (let i = 0; i < remove.length; i += CHUNK) send({ remove: remove.slice(i, i + CHUNK) })
    for (let i = 0; i < add.length; i += CHUNK) {
      send({ ...(reset && i === 0 ? { reset: true } : {}), add: add.slice(i, i + CHUNK) })
    }
    this.sent = new Map(this.wanted)
  }

  private async connect(): Promise<void> {
    const generation = this.generation
    let token: QuoteToken
    try {
      token =
        this.token && this.deps.now() < this.token.refreshAt ? this.token : await this.fetchToken()
    } catch (error) {
      if (generation === this.generation) this.retry(describe(error))
      return
    }
    if (generation === this.generation) this.open(token)
  }

  private fetchToken(): Promise<QuoteToken> {
    if (this.fetching) return this.fetching
    const generation = this.generation
    const fetching = this.session
      .run((client) => readQuoteToken(client, this.deps.now))
      .then(
        (token) => {
          if (this.fetching === fetching) this.fetching = null
          if (generation === this.generation) {
            this.token = token
            this.deps.clearTimer(this.refreshTimer)
            this.refreshTimer = this.deps.setTimer(
              () => this.refresh(),
              Math.max(0, token.refreshAt - this.deps.now())
            )
          }
          return token
        },
        (error: unknown) => {
          if (this.fetching === fetching) this.fetching = null
          throw error
        }
      )
    this.fetching = fetching
    return fetching
  }

  // A new token before the old one runs out, kept for the next connection. The open one is left
  // alone: if the stream ends it when its token expires, the reconnect uses the new token.
  private refresh(): void {
    const generation = this.generation
    this.fetchToken().catch(() => {
      if (generation === this.generation) {
        this.refreshTimer = this.deps.setTimer(() => this.refresh(), TOKEN_RETRY_MS)
      }
    })
  }

  private open(token: QuoteToken): void {
    const conn: Connection = {
      socket: null,
      token: token.value,
      authSent: false,
      authorized: false,
      channelOpen: false,
      connectedAt: null,
      lastHeard: this.deps.now(),
      lastError: null,
      fields: { ...EVENT_FIELDS },
      handshake: null,
      keepalive: null
    }
    this.conn = conn
    const live = (): boolean => this.conn === conn
    conn.handshake = this.deps.setTimer(() => {
      if (live()) this.drop(conn.lastError ?? 'The market data stream did not answer')
    }, HANDSHAKE_MS)
    try {
      conn.socket = this.deps.openSocket(token.url, {
        open: () => {
          if (live()) this.opened(conn)
        },
        message: (text) => {
          if (live()) this.receive(conn, text)
        },
        close: (reason) => {
          if (live())
            this.drop(
              conn.lastError ?? `The market data stream closed${reason ? `: ${reason}` : ''}`
            )
        }
      })
    } catch (error) {
      // A URL the websocket will not take.
      this.drop(describe(error))
    }
  }

  private opened(conn: Connection): void {
    this.send(conn, {
      type: 'SETUP',
      channel: 0,
      version: PROTOCOL_VERSION,
      keepaliveTimeout: KEEPALIVE_TIMEOUT,
      acceptKeepaliveTimeout: KEEPALIVE_TIMEOUT
    })
    conn.lastHeard = this.deps.now()
    this.keepalive(conn)
  }

  private keepalive(conn: Connection): void {
    conn.keepalive = this.deps.setTimer(() => {
      if (this.conn !== conn) return
      if (this.deps.now() - conn.lastHeard > SILENCE_MS) {
        this.drop('The market data stream went quiet')
        return
      }
      this.send(conn, { type: 'KEEPALIVE', channel: 0 })
      this.keepalive(conn)
    }, KEEPALIVE_MS)
  }

  private receive(conn: Connection, text: string): void {
    conn.lastHeard = this.deps.now()
    let message: Record<string, unknown>
    try {
      message = JSON.parse(text)
    } catch {
      return
    }
    if (typeof message !== 'object' || message === null) return
    const feed = message.channel === FEED_CHANNEL
    switch (message.type) {
      case 'AUTH_STATE':
        this.authState(conn, message.state)
        break
      case 'CHANNEL_OPENED':
        if (feed) this.channelOpened(conn)
        break
      case 'CHANNEL_CLOSED':
        if (feed) this.drop('The market data channel closed')
        break
      case 'FEED_CONFIG':
        if (feed) this.feedConfig(conn, message.eventFields)
        break
      case 'FEED_DATA':
        if (feed) this.receiveData(decodeFeedData(message.data, conn.fields))
        break
      case 'ERROR':
        this.error(conn, String(message.error), String(message.message ?? ''))
        break
    }
  }

  private authState(conn: Connection, state: unknown): void {
    if (state === 'UNAUTHORIZED') {
      // The first one, after SETUP, asks for the token; one after AUTH refuses it.
      if (conn.authSent) {
        this.refused()
        return
      }
      conn.authSent = true
      this.send(conn, { type: 'AUTH', channel: 0, token: conn.token })
    } else if (state === 'AUTHORIZED' && !conn.authorized) {
      conn.authorized = true
      this.send(conn, {
        type: 'CHANNEL_REQUEST',
        channel: FEED_CHANNEL,
        service: 'FEED',
        parameters: { contract: 'AUTO' }
      })
    }
  }

  private channelOpened(conn: Connection): void {
    if (conn.channelOpen) return
    conn.channelOpen = true
    conn.connectedAt = this.deps.now()
    this.deps.clearTimer(conn.handshake)
    this.send(conn, {
      type: 'FEED_SETUP',
      channel: FEED_CHANNEL,
      acceptAggregationPeriod: AGGREGATION_PERIOD,
      acceptDataFormat: 'COMPACT',
      acceptEventFields: EVENT_FIELDS
    })
    this.sendSubscriptions(conn, true)
    this.setLink({ state: 'connected' })
  }

  // The fields the server will send, which may differ from those asked for.
  private feedConfig(conn: Connection, fields: unknown): void {
    this.deps.log?.([{ at: this.deps.now(), type: 'FEED_CONFIG', eventFields: fields }])
    if (typeof fields !== 'object' || fields === null) return
    for (const [type, names] of Object.entries(fields)) {
      if (Array.isArray(names) && names.every((n) => typeof n === 'string')) {
        conn.fields = { ...conn.fields, [type]: names }
      }
    }
  }

  private error(conn: Connection, code: string, text: string): void {
    if (code === 'UNAUTHORIZED' && !conn.authorized) {
      this.refused()
      return
    }
    // The protocol makes errors informational; the server closes the connection if it has to.
    conn.lastError = `The market data stream says: ${text || code}`
    console.warn(`DXLink ${code}: ${text}`)
  }

  private refused(): void {
    this.token = null
    this.drop('The market data stream refused its token')
  }

  private receiveData(events: FeedEvent[]): void {
    const now = this.deps.now()
    if (this.deps.log) {
      const logged = events.filter((event) => LOGGED_EVENTS.has(String(event.eventType)))
      if (logged.length) this.deps.log(logged.map((event) => ({ at: now, ...event })))
    }
    for (const event of events) {
      const symbol = event.eventSymbol
      if (typeof symbol !== 'string') continue
      const type = event.eventType
      if (type === 'Candle') {
        this.receiveCandle(symbol, event)
      } else if (typeof type === 'string' && this.wanted.has(entryKey(type, symbol))) {
        if (type === 'Greeks') {
          const greeks = toGreeks(event, now)
          this.greeks.set(symbol, greeks)
          this.pendingGreeks.set(symbol, greeks)
          continue
        }
        const quote = mergeQuote(this.quotes.get(symbol), event, now)
        if (!quote) continue
        this.quotes.set(symbol, quote)
        this.pendingQuotes.set(symbol, quote)
        this.events.tick(quote)
      }
    }
    this.scheduleBatch()
  }

  private receiveCandle(symbol: string, event: FeedEvent): void {
    const stream = this.streams.get(normalizeCandleSymbol(symbol))
    const candle = toCandleEvent(event)
    if (!stream || !candle) return
    const change = stream.series.apply(candle)
    if (!change) return
    for (const key of stream.keys) {
      const info = this.candleKeys.get(key)
      if (!info) continue
      if (change.replace) {
        if (change.snapshot) info.complete = true
        this.markCandles(key, true)
      } else {
        this.markCandles(
          key,
          false,
          change.bars.filter((bar) => bar.time * 1000 >= info.from)
        )
      }
    }
  }

  private markCandles(key: string, replace: boolean, bars: Bar[] = []): void {
    if (!replace && !bars.length) return
    let pending = this.pendingCandles.get(key)
    if (!pending) this.pendingCandles.set(key, (pending = { replace: false, bars: new Map() }))
    if (replace) {
      pending.replace = true
      pending.bars.clear()
    } else if (!pending.replace) {
      for (const bar of bars) pending.bars.set(bar.time, bar)
    }
  }

  // Batches go out at most every BATCH_MS, the first change after a quiet spell at once.
  private scheduleBatch(): void {
    if (this.batchTimer !== null) return
    const pending =
      this.pendingQuotes.size +
      this.pendingGreeks.size +
      this.pendingCandles.size +
      this.pendingDropped.size
    if (!pending) return
    const wait = Math.max(0, this.lastBatch + BATCH_MS - this.deps.now())
    this.batchTimer = this.deps.setTimer(() => this.flush(), wait)
  }

  private flush(): void {
    this.batchTimer = null
    this.lastBatch = this.deps.now()
    const candles: CandleUpdate[] = []
    for (const [key, pending] of this.pendingCandles) {
      const info = this.candleKeys.get(key)
      const stream = info && this.streams.get(info.stream)
      if (!info || !stream) continue
      candles.push({
        key,
        bars: pending.replace
          ? stream.series.since(info.from)
          : [...pending.bars.values()].sort((a, b) => a.time - b.time),
        snapshot: pending.replace,
        complete: info.complete
      })
    }
    for (const key of this.pendingDropped) {
      candles.push({ key, bars: [], snapshot: true, complete: true })
    }
    const batch: MarketBatch = {
      quotes: [...this.pendingQuotes.values()],
      greeks: [...this.pendingGreeks.values()],
      candles
    }
    this.pendingQuotes = new Map()
    this.pendingGreeks = new Map()
    this.pendingCandles = new Map()
    this.pendingDropped = new Set()
    if (batch.quotes.length || batch.greeks.length || batch.candles.length) this.events.batch(batch)
  }

  private drop(reason: string): void {
    const conn = this.conn
    if (conn?.connectedAt != null && this.deps.now() - conn.connectedAt >= STABLE_MS) {
      this.attempt = 0
    }
    this.close()
    if (this.running) this.retry(reason)
  }

  private retry(reason: string): void {
    const ceiling = Math.min(RETRY_MAX_MS, RETRY_FIRST_MS * 2 ** this.attempt++)
    this.setLink({ state: 'retrying', message: reason })
    this.retryTimer = this.deps.setTimer(
      () => {
        this.retryTimer = null
        void this.connect()
      },
      ceiling * (0.5 + this.deps.random() / 2)
    )
  }

  // Ends the connection, if there is one, and anything half received on it.
  private close(): void {
    const conn = this.conn
    this.conn = null
    this.deps.clearTimer(this.retryTimer)
    this.retryTimer = null
    this.sent.clear()
    for (const stream of this.streams.values()) stream.series.reset()
    if (!conn) return
    this.deps.clearTimer(conn.handshake)
    this.deps.clearTimer(conn.keepalive)
    try {
      conn.socket?.close()
    } catch {
      // Already closed.
    }
  }

  private send(conn: Connection, message: object): void {
    try {
      conn.socket?.send(JSON.stringify(message))
    } catch {
      // The socket is closing; its close event reconnects.
    }
  }

  private setLink(link: LinkState): void {
    const message = (l: LinkState): string => ('message' in l ? l.message : '')
    if (link.state === this.link.state && message(link) === message(this.link)) return
    this.link = link
    this.events.state()
  }
}

export function createFeed(session: TastytradeSession, events: FeedEvents): MarketFeed {
  return new TastytradeFeed(session, events)
}
