import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LinkState, MarketBatch, Quote, Subscription } from '../../shared/broker'
import type { TastytradeClient } from './client'
import { REMOVE_EVENT, SNAPSHOT_BEGIN, SNAPSHOT_END } from './dxlinkCandles'
import { TastytradeFeed, type FeedDeps, type FeedSession, type SocketHandlers } from './feed'

const START = Date.parse('2026-12-10T15:00:00Z')
const URL_1 = 'wss://dxlink.example.com/realtime'

type Message = Record<string, unknown>

class FakeSocket {
  sent: Message[] = []
  closed = false
  constructor(
    readonly url: string,
    private readonly on: SocketHandlers
  ) {}
  send(text: string): void {
    this.sent.push(JSON.parse(text))
  }
  close(): void {
    this.closed = true
  }
  // The server's side.
  open(): void {
    this.on.open()
  }
  receive(message: Message): void {
    this.on.message(JSON.stringify(message))
  }
  end(reason = ''): void {
    this.on.close(reason)
  }
  types(): unknown[] {
    return this.sent.map((m) => m.type)
  }
  last(type: string): Message | undefined {
    return this.sent.findLast((m) => m.type === type)
  }
  subscriptions(): Message[] {
    return this.sent.filter((m) => m.type === 'FEED_SUBSCRIPTION')
  }
  // SETUP, AUTH and the feed channel, as DXLink answers them.
  handshake(): void {
    this.open()
    this.receive({ type: 'SETUP', channel: 0, keepaliveTimeout: 60, acceptKeepaliveTimeout: 60 })
    this.receive({ type: 'AUTH_STATE', channel: 0, state: 'UNAUTHORIZED' })
    this.receive({ type: 'AUTH_STATE', channel: 0, state: 'AUTHORIZED', userId: 'user' })
    this.receive({ type: 'CHANNEL_OPENED', channel: 1, service: 'FEED', parameters: {} })
  }
  data(data: unknown[]): void {
    this.receive({ type: 'FEED_DATA', channel: 1, data })
  }
}

const quoteToken = (token: string, expiresAt?: number): Record<string, string> => ({
  token,
  'dxlink-url': URL_1,
  level: 'api',
  ...(expiresAt ? { 'expires-at': new Date(expiresAt).toISOString() } : {})
})

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

interface Harness {
  feed: TastytradeFeed
  session: { state: LinkState }
  sockets: FakeSocket[]
  tokenCalls: number[]
  states: LinkState[]
  batches: { at: number; batch: MarketBatch }[]
  ticks: Quote[]
  advance(ms: number): Promise<void>
  start(subscriptions?: Subscription[]): Promise<FakeSocket>
}

function setup(tokens: unknown[] = [quoteToken('quote-1')]): Harness {
  let now = START
  let timers: { at: number; run: () => void }[] = []
  const sockets: FakeSocket[] = []
  const tokenCalls: number[] = []
  const states: LinkState[] = []
  const batches: { at: number; batch: MarketBatch }[] = []
  const ticks: Quote[] = []

  const client = {
    get: async () => {
      tokenCalls.push(now)
      const next = tokens.length > 1 ? tokens.shift() : tokens[0]
      if (next instanceof Error) throw next
      return next
    },
    hide: () => {}
  } as unknown as TastytradeClient
  const session = {
    state: { state: 'connected' } as LinkState,
    run: (read) => read(client)
  } as FeedSession

  const deps: FeedDeps = {
    now: () => now,
    random: () => 0,
    setTimer: (run, ms) => {
      const timer = { at: now + ms, run }
      timers.push(timer)
      return timer
    },
    clearTimer: (timer) => {
      timers = timers.filter((t) => t !== timer)
    },
    openSocket: (url, on) => {
      const socket = new FakeSocket(url, on)
      sockets.push(socket)
      return socket
    }
  }

  const feed = new TastytradeFeed(
    session,
    {
      tick: (quote) => ticks.push(quote),
      batch: (batch) => batches.push({ at: now, batch }),
      state: () => states.push(feed.state)
    },
    deps
  )

  // Moves the clock on, running each timer that falls due in order.
  async function advance(ms: number): Promise<void> {
    const end = now + ms
    for (;;) {
      await settle()
      const due = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0]
      if (!due) break
      timers = timers.filter((t) => t !== due)
      now = due.at
      due.run()
    }
    now = end
    await settle()
  }

  async function start(subscriptions: Subscription[] = []): Promise<FakeSocket> {
    feed.setSubscriptions(subscriptions)
    feed.sessionChanged()
    await settle()
    const socket = sockets.at(-1)!
    socket.handshake()
    return socket
  }

  return { feed, session, sockets, tokenCalls, states, batches, ticks, advance, start }
}

const quote = (symbol: string): Subscription => ({ kind: 'quote', symbol })
const greeks = (symbol: string): Subscription => ({ kind: 'greeks', symbol })
const candles = (symbol: string, from: number): Subscription => ({
  kind: 'candles',
  symbol,
  period: '5m',
  from
})
const entries = (message: Message | undefined, field: 'add' | 'remove'): string[] =>
  ((message?.[field] ?? []) as { type: string; symbol: string }[])
    .map((e) => `${e.type} ${e.symbol}`)
    .sort()

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Tastytrade feed: protocol', () => {
  it('fetches a quote token, runs the DXLink handshake and subscribes', async () => {
    const t = setup()
    const socket = await t.start([quote('SPY')])
    expect(t.tokenCalls).toHaveLength(1)
    expect(socket.url).toBe(URL_1)
    expect(socket.sent.slice(0, 4)).toEqual([
      {
        type: 'SETUP',
        channel: 0,
        version: '0.1-DXF-JS/0.3.0',
        keepaliveTimeout: 60,
        acceptKeepaliveTimeout: 60
      },
      { type: 'AUTH', channel: 0, token: 'quote-1' },
      {
        type: 'CHANNEL_REQUEST',
        channel: 1,
        service: 'FEED',
        parameters: { contract: 'AUTO' }
      },
      expect.objectContaining({
        type: 'FEED_SETUP',
        channel: 1,
        acceptDataFormat: 'COMPACT',
        acceptAggregationPeriod: 0.1
      })
    ])
    expect(Object.keys(socket.sent[3].acceptEventFields as object).sort()).toEqual([
      'Candle',
      'Greeks',
      'Quote',
      'Summary',
      'Trade',
      'TradeETH'
    ])
    expect(socket.sent[4]).toMatchObject({ type: 'FEED_SUBSCRIPTION', channel: 1, reset: true })
    expect(entries(socket.sent[4], 'add')).toEqual([
      'Quote SPY',
      'Summary SPY',
      'Trade SPY',
      'TradeETH SPY'
    ])
    expect(t.states.map((s) => s.state)).toEqual(['connecting', 'connected'])
  })

  it('sends a keepalive every 30 seconds and reconnects when the server goes quiet', async () => {
    const t = setup()
    const socket = await t.start()
    await t.advance(30_000)
    expect(socket.last('KEEPALIVE')).toEqual({ type: 'KEEPALIVE', channel: 0 })
    socket.receive({ type: 'KEEPALIVE', channel: 0 })
    await t.advance(60_000)
    expect(socket.closed).toBe(false)
    await t.advance(30_000)
    expect(socket.closed).toBe(true)
    expect(t.feed.state).toEqual({
      state: 'retrying',
      message: 'The market data stream went quiet'
    })
  })

  it('disconnects when the session signs out', async () => {
    const t = setup()
    const socket = await t.start()
    t.session.state = { state: 'off' }
    t.feed.sessionChanged()
    expect(socket.closed).toBe(true)
    expect(t.feed.state).toEqual({ state: 'off' })
    await t.advance(600_000)
    expect(t.sockets).toHaveLength(1)
  })
})

describe('Tastytrade feed: subscriptions', () => {
  it('sends only the difference, and a symbol wanted for quote and greeks needs Quote once', async () => {
    const t = setup()
    const socket = await t.start([quote('SPY'), greeks('.SPY261218C600')])
    expect(entries(socket.sent[4], 'add')).toEqual([
      'Greeks .SPY261218C600',
      'Quote .SPY261218C600',
      'Quote SPY',
      'Summary SPY',
      'Trade SPY',
      'TradeETH SPY'
    ])

    t.feed.setSubscriptions([quote('SPY'), quote('.SPY261218C600'), greeks('.SPY261218C600')])
    const [added] = socket.subscriptions().slice(1)
    expect(added.reset).toBeUndefined()
    expect(entries(added, 'add')).toEqual([
      'Summary .SPY261218C600',
      'Trade .SPY261218C600',
      'TradeETH .SPY261218C600'
    ])
    expect(added.remove).toBeUndefined()

    t.feed.setSubscriptions([greeks('.SPY261218C600'), quote('QQQ')])
    const changes = socket.subscriptions().slice(2)
    expect(entries(changes[0], 'remove')).toEqual([
      'Quote SPY',
      'Summary .SPY261218C600',
      'Summary SPY',
      'Trade .SPY261218C600',
      'Trade SPY',
      'TradeETH .SPY261218C600',
      'TradeETH SPY'
    ])
    expect(entries(changes[1], 'add')).toEqual([
      'Quote QQQ',
      'Summary QQQ',
      'Trade QQQ',
      'TradeETH QQQ'
    ])

    t.feed.setSubscriptions([greeks('.SPY261218C600'), quote('QQQ')])
    expect(socket.subscriptions()).toHaveLength(4)
  })

  it('subscribes candles once per symbol and period, from the earliest start asked for', async () => {
    const t = setup()
    const from = START - 3_600_000
    const socket = await t.start([candles('SPY', from)])
    expect(socket.sent[4].add).toEqual([
      { type: 'Candle', symbol: 'SPY{=5m,tho=true}', fromTime: from }
    ])
    // A later start is served from what is held; an earlier one asks again.
    t.feed.setSubscriptions([candles('SPY', from), candles('SPY', from + 600_000)])
    expect(socket.subscriptions()).toHaveLength(1)
    t.feed.setSubscriptions([candles('SPY', from), candles('SPY', from - 600_000)])
    expect(socket.subscriptions()[1].add).toEqual([
      { type: 'Candle', symbol: 'SPY{=5m,tho=true}', fromTime: from - 600_000 }
    ])
    t.feed.setSubscriptions([])
    expect(socket.subscriptions()[2].remove).toEqual([
      { type: 'Candle', symbol: 'SPY{=5m,tho=true}', fromTime: from - 600_000 }
    ])
  })

  it('keeps to 100 candle series and gives the rest an empty, finished series', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const t = setup()
    const many = Array.from({ length: 105 }, (_, i) => candles(`S${i}`, START - 60_000))
    const socket = await t.start(many)
    expect(socket.sent[4].add).toHaveLength(100)
    await t.advance(250)
    const left = t.batches.at(-1)!.batch.candles
    expect(left.map((c) => c.key)).toEqual(
      Array.from({ length: 5 }, (_, i) => `candles:S${100 + i}{=5m}@${START - 60_000}`)
    )
    expect(left[0]).toMatchObject({ bars: [], snapshot: true, complete: true })
  })
})

describe('Tastytrade feed: data', () => {
  it('merges quote events per symbol, ticks every change and batches only the latest', async () => {
    const t = setup()
    const socket = await t.start([quote('AAPL'), quote('MSFT')])
    socket.data([
      'Quote',
      ['Quote', 'AAPL', 199.5, 199.52, 300, 'NaN', 'Quote', 'MSFT', 410, 410.1, 100, 200],
      'Trade',
      ['Trade', 'AAPL', 199.51, 50, 9_000_000, START, false],
      'Summary',
      ['Summary', 'AAPL', 20798, 197, 201, 196.5, 'NaN', 20797, 198.25]
    ])
    expect(t.ticks.map((q) => q.symbol)).toEqual(['AAPL', 'MSFT', 'AAPL', 'AAPL'])
    await t.advance(0)
    const [first] = t.batches
    expect(first.batch.quotes).toHaveLength(2)
    expect(first.batch.quotes.find((q) => q.symbol === 'AAPL')).toMatchObject({
      bid: 199.5,
      askSize: null,
      last: 199.51,
      dayVolume: 9_000_000,
      prevClose: 198.25,
      lastTime: START,
      dayDate: '2026-12-11',
      prevCloseDate: '2026-12-10'
    })
  })

  it('hands over the latest quote it holds, for a window joining a running subscription', async () => {
    const t = setup()
    const socket = await t.start([quote('AAPL')])
    socket.data(['Trade', ['Trade', 'AAPL', 199.51, 50, 9_000_000, START, false]])
    const latest = t.feed.latest(['quote:AAPL', 'quote:MSFT', 'greeks:AAPL'])
    expect(latest.quotes.map((q) => [q.symbol, q.last])).toEqual([['AAPL', 199.51]])
    expect(latest.greeks).toEqual([])
    // Dropped with its subscription, so a later window never gets a stale price.
    t.feed.setSubscriptions([])
    expect(t.feed.latest(['quote:AAPL']).quotes).toEqual([])
  })

  it('sends batches at most four times a second', async () => {
    const t = setup()
    const socket = await t.start([quote('AAPL')])
    for (let i = 0; i < 20; i++) {
      socket.data(['Trade', ['Trade', 'AAPL', 100 + i, 1, 1000 + i, START + i, false]])
      await t.advance(50)
    }
    await t.advance(250)
    const times = t.batches.map((b) => b.at)
    expect(times.length).toBeLessThanOrEqual(5)
    for (let i = 1; i < times.length; i++)
      expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(250)
    expect(t.batches.every((b) => b.batch.quotes.length === 1)).toBe(true)
    expect(t.batches.at(-1)!.batch.quotes[0].last).toBe(119)
    expect(t.ticks).toHaveLength(20)
  })

  it('ignores events for symbols no longer subscribed', async () => {
    const t = setup()
    const socket = await t.start([quote('AAPL')])
    t.feed.setSubscriptions([])
    socket.data(['Trade', ['Trade', 'AAPL', 100, 1, 1000, START, false]])
    await t.advance(250)
    expect(t.ticks).toEqual([])
  })

  it('holds candles per subscription, without the snapshot placeholder', async () => {
    const t = setup()
    const from = Date.parse('2026-12-10T14:30:00Z')
    const later = from + 600_000
    const socket = await t.start([candles('SPY', from), candles('SPY', later)])
    const symbol = 'SPY{=5m,tho=true}'
    const row = (
      minutes: number,
      flags: number,
      close: number | string = 100 + minutes
    ): unknown[] => ['Candle', symbol, flags, from + minutes * 60_000, 100, 101, 99, close, 1000]
    // Newest first; nothing starts exactly at `from`, so the last event is a placeholder there.
    socket.data([
      'Candle',
      [
        ...row(20, SNAPSHOT_BEGIN),
        ...row(15, 0),
        ...row(10, 0),
        ...row(5, 0),
        ...row(0, SNAPSHOT_END | REMOVE_EVENT, 'NaN')
      ]
    ])
    await t.advance(250)
    const early = `candles:SPY{=5m}@${from}`
    const late = `candles:SPY{=5m}@${later}`
    const closes = (key: string): number[] => t.feed.candles(key)!.bars.map((b) => b.close)
    expect(closes(early)).toEqual([105, 110, 115, 120])
    expect(closes(late)).toEqual([110, 115, 120])
    expect(t.feed.candles(early)).toMatchObject({ snapshot: true, complete: true })
    const updates = t.batches.at(-1)!.batch.candles
    expect(updates.map((u) => [u.key, u.snapshot, u.complete, u.bars.length])).toEqual([
      [early, true, true, 4],
      [late, true, true, 3]
    ])

    socket.data(['Candle', [...row(20, 0, 121), ...row(25, 0)]])
    await t.advance(250)
    const live = t.batches.at(-1)!.batch.candles
    expect(live[0]).toMatchObject({ key: early, snapshot: false, complete: true })
    expect(live[0].bars.map((b) => b.close)).toEqual([121, 125])
    expect(closes(early)).toEqual([105, 110, 115, 121, 125])
  })
})

describe('Tastytrade feed: reconnecting', () => {
  it('backs off after drops and resubscribes everything on the new connection', async () => {
    const t = setup()
    const first = await t.start([quote('SPY'), candles('SPY', START - 60_000)])
    first.end('going away')
    expect(t.feed.state).toEqual({
      state: 'retrying',
      message: 'The market data stream closed: going away'
    })
    // Waits are cut to half at random() = 0: 0.5 s, 1 s, 2 s, 4 s...
    await t.advance(499)
    expect(t.sockets).toHaveLength(1)
    await t.advance(1)
    expect(t.sockets).toHaveLength(2)
    t.sockets[1].end()
    await t.advance(999)
    expect(t.sockets).toHaveLength(2)
    await t.advance(1)
    expect(t.sockets).toHaveLength(3)

    const socket = t.sockets[2]
    socket.handshake()
    expect(t.feed.state).toEqual({ state: 'connected' })
    const [resubscribe] = socket.subscriptions()
    expect(resubscribe.reset).toBe(true)
    expect(entries(resubscribe, 'add')).toEqual([
      'Candle SPY{=5m,tho=true}',
      'Quote SPY',
      'Summary SPY',
      'Trade SPY',
      'TradeETH SPY'
    ])
    expect(t.tokenCalls).toHaveLength(1)
  })

  it('gives up on a handshake that does not finish', async () => {
    const t = setup()
    t.feed.sessionChanged()
    await t.advance(0)
    t.sockets[0].open()
    await t.advance(20_000)
    expect(t.sockets[0].closed).toBe(true)
    expect(t.feed.state.state).toBe('retrying')
  })

  it('tries again after a wait when the token cannot be fetched', async () => {
    const t = setup([new Error('Could not reach Tastytrade'), quoteToken('quote-1')])
    t.feed.sessionChanged()
    await t.advance(0)
    expect(t.feed.state).toEqual({ state: 'retrying', message: 'Could not reach Tastytrade' })
    await t.advance(500)
    expect(t.tokenCalls).toEqual([START, START + 500])
    expect(t.sockets).toHaveLength(1)
  })
})

describe('Tastytrade feed: quote token', () => {
  it('fetches a new token and reconnects when the stream refuses it', async () => {
    const t = setup([quoteToken('quote-1'), quoteToken('quote-2')])
    t.feed.sessionChanged()
    await t.advance(0)
    const first = t.sockets[0]
    first.open()
    first.receive({ type: 'AUTH_STATE', channel: 0, state: 'UNAUTHORIZED' })
    first.receive({ type: 'AUTH_STATE', channel: 0, state: 'UNAUTHORIZED' })
    expect(first.closed).toBe(true)
    expect(t.feed.state).toEqual({
      state: 'retrying',
      message: 'The market data stream refused its token'
    })
    await t.advance(500)
    t.sockets[1].handshake()
    expect(t.sockets[1].last('AUTH')).toEqual({ type: 'AUTH', channel: 0, token: 'quote-2' })
    expect(t.tokenCalls).toHaveLength(2)
  })

  it('takes an UNAUTHORIZED error before authorization as a refusal', async () => {
    const t = setup([quoteToken('quote-1'), quoteToken('quote-2')])
    t.feed.sessionChanged()
    await t.advance(0)
    t.sockets[0].open()
    t.sockets[0].receive({ type: 'ERROR', channel: 0, error: 'UNAUTHORIZED', message: 'bad token' })
    expect(t.feed.state.state).toBe('retrying')
    await t.advance(500)
    t.sockets[1].handshake()
    expect(t.sockets[1].last('AUTH')?.token).toBe('quote-2')
  })

  it('fetches a new token before the old one expires, without dropping the stream', async () => {
    // A four-minute token is replaced a quarter of its life early.
    const t = setup([quoteToken('quote-1', START + 240_000), quoteToken('quote-2')])
    const socket = await t.start()
    for (let i = 0; i < 6; i++) {
      await t.advance(i === 5 ? 29_999 : 30_000)
      socket.receive({ type: 'KEEPALIVE', channel: 0 })
    }
    expect(t.tokenCalls).toHaveLength(1)
    await t.advance(1)
    expect(t.tokenCalls).toHaveLength(2)
    expect(socket.closed).toBe(false)

    socket.end()
    await t.advance(500)
    t.sockets[1].handshake()
    expect(t.sockets[1].last('AUTH')?.token).toBe('quote-2')
  })

  it('replaces a 24-hour token an hour early, and one with a stated expiry to match', async () => {
    const t = setup([quoteToken('quote-1'), quoteToken('quote-2', START + 25 * 3_600_000)])
    t.feed.sessionChanged()
    await t.advance(23 * 3_600_000 - 1)
    expect(t.tokenCalls).toHaveLength(1)
    await t.advance(1)
    expect(t.tokenCalls).toHaveLength(2)
    // Two hours left: replaced half an hour early.
    await t.advance(3_600_000 + 30 * 60_000 - 1)
    expect(t.tokenCalls).toHaveLength(2)
    await t.advance(1)
    expect(t.tokenCalls).toHaveLength(3)
  })
})
