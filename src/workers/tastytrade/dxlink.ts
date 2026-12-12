import type { CandlePeriod, Greeks, Quote } from '../../shared/broker'

// DXLink, the websocket protocol of Tastytrade's market data provider dxFeed. Checked on
// 2026-12-11 against developer.tastytrade.com (docs/guides/stream-market-data.md,
// docs/concepts/streaming.md, asyncapi/tastytrade-streaming.asyncapi.yaml) and dxFeed's own
// specification (github.com/dxFeed/dxLink, dxlink-specification/asyncapi.yml).

// Tastytrade's documented client version. The server answers with its own.
export const PROTOCOL_VERSION = '0.1-DXF-JS/0.3.0'

// dxFeed asks clients to open service channels on odd numbers.
export const FEED_CHANNEL = 1

// Seconds. The server drops a client that sends nothing for this long, and so do we.
export const KEEPALIVE_TIMEOUT = 60

// Seconds the server may hold events back to merge them; we batch to windows every 250 ms.
export const AGGREGATION_PERIOD = 0.1

// The fields asked for per event type. The server confirms or changes them in FEED_CONFIG, and
// COMPACT rows arrive in that order.
export const EVENT_FIELDS: Record<string, readonly string[]> = {
  Quote: ['eventType', 'eventSymbol', 'bidPrice', 'askPrice', 'bidSize', 'askSize'],
  // dxFeed documents Trade as regular hours and TradeETH as extended hours (dxLink asyncapi.yml,
  // TradeEvent and TradeETHEvent), and a quote keeps whichever traded last. On Tastytrade on
  // 2026-12-11 TradeETH sent nothing and Trade carried the after-hours trades, flagged by
  // extendedTradingHours.
  Trade: ['eventType', 'eventSymbol', 'price', 'size', 'dayVolume', 'time', 'extendedTradingHours'],
  TradeETH: ['eventType', 'eventSymbol', 'price', 'size', 'time', 'extendedTradingHours'],
  Summary: [
    'eventType',
    'eventSymbol',
    'dayId',
    'dayOpenPrice',
    'dayHighPrice',
    'dayLowPrice',
    'dayClosePrice',
    'prevDayId',
    'prevDayClosePrice'
  ],
  Greeks: [
    'eventType',
    'eventSymbol',
    'price',
    'volatility',
    'delta',
    'gamma',
    'theta',
    'rho',
    'vega'
  ],
  Candle: [
    'eventType',
    'eventSymbol',
    'eventFlags',
    'time',
    'open',
    'high',
    'low',
    'close',
    'volume'
  ]
}

// One subscription on the stream: an event type for one symbol. Candles also carry the time
// their history starts from, in milliseconds.
export interface StreamEntry {
  type: string
  symbol: string
  fromTime?: number
}

export const entryKey = (type: string, symbol: string): string => `${type}|${symbol}`

// dxFeed writes a period of one unit as the unit alone ('5m' but 'm', 'h', 'd') and may name
// events that way whatever was subscribed. `tho=true` keeps only regular trading hours, which
// is what a trading session means in this app (docs/PLAN.md, Core design).
const PERIODS: Record<CandlePeriod, string> = {
  '1m': 'm',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '1h': 'h',
  '1d': 'd'
}

export const candleSymbol = (symbol: string, period: CandlePeriod): string =>
  `${symbol}{=${PERIODS[period]},tho=true}`

export const normalizeCandleSymbol = (symbol: string): string =>
  symbol.replace(/\{=1([a-z])/, '{=$1')

// DXLink sends missing values as NaN, which JSON carries as the string "NaN".
export function num(value: unknown): number | null {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim()
        ? Number(value)
        : NaN
  return Number.isFinite(n) ? n : null
}

export type FeedEvent = Record<string, unknown>

// FEED_DATA's events. In COMPACT form `data` alternates an event type and one flat array of
// values holding every event of that type, each in the order of that type's fields.
export function decodeFeedData(
  data: unknown,
  fields: Record<string, readonly string[]>
): FeedEvent[] {
  if (!Array.isArray(data)) return []
  if (data.every((item) => typeof item === 'object' && item !== null && !Array.isArray(item))) {
    return data as FeedEvent[]
  }
  const events: FeedEvent[] = []
  for (let i = 0; i + 1 < data.length; i += 2) {
    const type = data[i]
    const values = data[i + 1]
    const names = typeof type === 'string' ? fields[type] : undefined
    if (!names?.length || !Array.isArray(values)) continue
    for (let at = 0; at + names.length <= values.length; at += names.length) {
      const event: FeedEvent = {}
      for (let f = 0; f < names.length; f++) event[names[f]] = values[at + f]
      event.eventType = type
      events.push(event)
    }
  }
  return events
}

export const emptyQuote = (symbol: string): Quote => ({
  symbol,
  bid: null,
  ask: null,
  bidSize: null,
  askSize: null,
  last: null,
  lastSize: null,
  dayVolume: null,
  dayOpen: null,
  dayHigh: null,
  dayLow: null,
  prevClose: null,
  time: 0
})

type QuoteFields = Omit<Quote, 'symbol' | 'time'>

// dxFeed numbers days from 1970-01-01.
function dayDate(dayId: unknown): string | null {
  const n = num(dayId)
  return n !== null && n > 0 ? new Date(n * 86_400_000).toISOString().slice(0, 10) : null
}

// The last trade from a Trade or TradeETH event, unless the quote already holds a later one.
function lastTrade(event: FeedEvent, old: Quote | undefined): Partial<QuoteFields> {
  const price = num(event.price)
  // dxFeed sends 0 for a symbol with no trade yet.
  const at = num(event.time) || null
  const held = old?.lastTime ?? null
  const later = at === null ? held === null : held === null || at >= held
  if (price === null || !later) return {}
  const extended = event.extendedTradingHours
  return {
    last: price,
    lastSize: num(event.size),
    lastTime: at,
    lastExtended: typeof extended === 'boolean' ? extended : null
  }
}

function quoteFields(event: FeedEvent, old: Quote | undefined): Partial<QuoteFields> | null {
  switch (event.eventType) {
    case 'Quote':
      return {
        bid: num(event.bidPrice),
        ask: num(event.askPrice),
        bidSize: num(event.bidSize),
        askSize: num(event.askSize)
      }
    // Only Trade's day volume is the whole day's; TradeETH's counts extended hours alone.
    case 'Trade':
      return { ...lastTrade(event, old), dayVolume: num(event.dayVolume) }
    case 'TradeETH':
      return lastTrade(event, old)
    case 'Summary':
      return {
        dayOpen: num(event.dayOpenPrice),
        dayHigh: num(event.dayHighPrice),
        dayLow: num(event.dayLowPrice),
        dayClose: num(event.dayClosePrice),
        dayDate: dayDate(event.dayId),
        prevClose: num(event.prevDayClosePrice),
        prevCloseDate: dayDate(event.prevDayId)
      }
    default:
      return null
  }
}

// One symbol's quote with a Quote, Trade, TradeETH or Summary event merged in: bid and ask from
// Quote, the latest trade from Trade or TradeETH and the day's volume from Trade, the session's
// open, range and previous close from Summary. null when nothing changed.
export function mergeQuote(old: Quote | undefined, event: FeedEvent, time: number): Quote | null {
  const fields = quoteFields(event, old)
  if (!fields) return null
  const base = old ?? emptyQuote(String(event.eventSymbol))
  const keys = Object.keys(fields) as (keyof QuoteFields)[]
  if (old && keys.every((k) => fields[k] === old[k])) return null
  return { ...base, ...fields, time }
}

export function toGreeks(event: FeedEvent, time: number): Greeks {
  return {
    symbol: String(event.eventSymbol),
    price: num(event.price),
    volatility: num(event.volatility),
    delta: num(event.delta),
    gamma: num(event.gamma),
    theta: num(event.theta),
    vega: num(event.vega),
    rho: num(event.rho),
    time
  }
}
