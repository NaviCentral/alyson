import { describe, expect, it } from 'vitest'
import type { Quote } from '../../shared/broker'
import {
  candleSymbol,
  decodeFeedData,
  EVENT_FIELDS,
  mergeQuote,
  normalizeCandleSymbol,
  num,
  toGreeks
} from './dxlink'

const TIME = 1_765_000_000_000

describe('DXLink COMPACT data', () => {
  it('splits a flat value array into events in the order of their fields', () => {
    const fields = { Trade: ['eventType', 'eventSymbol', 'price', 'dayVolume', 'size'] }
    expect(
      decodeFeedData(
        ['Trade', ['Trade', 'SPY', 559.36, 13743299, 100.0, 'Trade', 'QQQ', 480.1, 'NaN', 'NaN']],
        fields
      )
    ).toEqual([
      { eventType: 'Trade', eventSymbol: 'SPY', price: 559.36, dayVolume: 13743299, size: 100 },
      { eventType: 'Trade', eventSymbol: 'QQQ', price: 480.1, dayVolume: 'NaN', size: 'NaN' }
    ])
  })

  it('reads several event types from one message and skips types it has no fields for', () => {
    const events = decodeFeedData(
      [
        'Quote',
        ['Quote', 'AAPL', 199.5, 199.52, 300, 'NaN'],
        'Profile',
        ['Profile', 'AAPL', 'Apple'],
        'Summary',
        ['Summary', 'AAPL', 20798, 197, 201, 196.5, 'NaN', 20797, 198.25]
      ],
      EVENT_FIELDS
    )
    expect(events.map((e) => [e.eventType, e.eventSymbol])).toEqual([
      ['Quote', 'AAPL'],
      ['Summary', 'AAPL']
    ])
    expect(events[0]).toMatchObject({ bidPrice: 199.5, askPrice: 199.52, askSize: 'NaN' })
  })

  it('ignores a partial row at the end', () => {
    const fields = { Trade: ['eventType', 'eventSymbol', 'price'] }
    expect(decodeFeedData(['Trade', ['Trade', 'SPY', 1, 'Trade', 'QQQ']], fields)).toHaveLength(1)
  })

  it('maps NaN and other non-numbers to null', () => {
    expect([num(1.5), num('NaN'), num(Number.NaN), num('Infinity'), num(null), num('')]).toEqual([
      1.5,
      null,
      null,
      null,
      null,
      null
    ])
  })
})

describe('Quote merging', () => {
  const quote = { eventType: 'Quote', eventSymbol: 'AAPL', bidPrice: 199.5, askPrice: 199.52 }
  const trade = {
    eventType: 'Trade',
    eventSymbol: 'AAPL',
    price: 199.51,
    size: 50,
    dayVolume: 9e6,
    time: TIME - 60_000,
    extendedTradingHours: false
  }
  const summary = {
    eventType: 'Summary',
    eventSymbol: 'AAPL',
    dayId: 20798,
    dayOpenPrice: 197,
    dayHighPrice: 201,
    dayLowPrice: 196.5,
    dayClosePrice: 'NaN',
    prevDayId: 20797,
    prevDayClosePrice: 198.25
  }

  it('takes bid and ask from Quote, the last sale from Trade and the day from Summary', () => {
    const merged = [quote, trade, summary].reduce(
      (q, event, i) => mergeQuote(q, event, TIME + i) ?? q,
      undefined as Quote | undefined
    )
    expect(merged).toEqual({
      symbol: 'AAPL',
      bid: 199.5,
      ask: 199.52,
      bidSize: null,
      askSize: null,
      last: 199.51,
      lastSize: 50,
      lastTime: TIME - 60_000,
      lastExtended: false,
      dayVolume: 9e6,
      dayOpen: 197,
      dayHigh: 201,
      dayLow: 196.5,
      dayClose: null,
      prevClose: 198.25,
      // dxFeed's day numbers: 20798 is 2026-12-11.
      dayDate: '2026-12-11',
      prevCloseDate: '2026-12-10',
      time: TIME + 2
    })
  })

  it('keeps whichever of Trade and TradeETH traded last, and the day volume from Trade', () => {
    const regular = mergeQuote(undefined, trade, TIME)!
    const eth = { eventType: 'TradeETH', eventSymbol: 'AAPL', price: 199.8, size: 10 }
    const after = mergeQuote(regular, { ...eth, time: TIME }, TIME)!
    expect(after).toMatchObject({ last: 199.8, lastSize: 10, lastTime: TIME, dayVolume: 9e6 })
    // An older trade arriving late, such as a snapshot on subscribing, changes nothing.
    expect(mergeQuote(after, trade, TIME + 1)).toBeNull()
    expect(mergeQuote(after, { ...eth, price: 199.1, time: TIME - 120_000 }, TIME + 1)).toBeNull()
    // Trade's day volume still counts when its last trade is older.
    expect(mergeQuote(after, { ...trade, dayVolume: 9.1e6 }, TIME + 1)).toMatchObject({
      last: 199.8,
      dayVolume: 9.1e6
    })
  })

  it('keeps whether the stream flags the last trade as outside regular hours', () => {
    const late = mergeQuote(undefined, { ...trade, extendedTradingHours: true }, TIME)!
    expect(late.lastExtended).toBe(true)
    const unflagged = { ...trade, extendedTradingHours: 'NaN' }
    expect(mergeQuote(undefined, unflagged, TIME)!.lastExtended).toBeNull()
  })

  it('takes a trade with no time only while it has no timed one', () => {
    const untimed = { eventType: 'Trade', eventSymbol: 'AAPL', price: 199.51, size: 50, time: 0 }
    const first = mergeQuote(undefined, untimed, TIME)!
    expect(first).toMatchObject({ last: 199.51, lastTime: null })
    const timed = mergeQuote(first, { ...untimed, price: 199.6, time: TIME }, TIME)!
    expect(timed).toMatchObject({ last: 199.6, lastTime: TIME })
    expect(mergeQuote(timed, { ...untimed, price: 199 }, TIME + 1)).toBeNull()
  })

  it('leaves the other events’ fields alone and clears a field sent as NaN', () => {
    const first = mergeQuote(mergeQuote(undefined, trade, TIME)!, quote, TIME)!
    const next = mergeQuote(first, { ...quote, bidPrice: 'NaN' }, TIME + 1)!
    expect(next).toMatchObject({ bid: null, ask: 199.52, last: 199.51 })
  })

  it('reports no change when an event repeats what is held', () => {
    const first = mergeQuote(undefined, quote, TIME)!
    expect(mergeQuote(first, quote, TIME + 1)).toBeNull()
  })

  it('maps greeks, with missing values as null', () => {
    expect(
      toGreeks(
        {
          eventType: 'Greeks',
          eventSymbol: '.SPY261218C600',
          price: 12.4,
          volatility: 0.18,
          delta: 0.55,
          gamma: 0.01,
          theta: -0.12,
          rho: 'NaN',
          vega: 0.4
        },
        TIME
      )
    ).toEqual({
      symbol: '.SPY261218C600',
      price: 12.4,
      volatility: 0.18,
      delta: 0.55,
      gamma: 0.01,
      theta: -0.12,
      vega: 0.4,
      rho: null,
      time: TIME
    })
  })
})

describe('Candle symbols', () => {
  it('writes dxFeed periods and regular hours, and matches the single-unit spelling', () => {
    expect(candleSymbol('SPY', '5m')).toBe('SPY{=5m,tho=true}')
    expect(candleSymbol('SPY', '1h')).toBe('SPY{=h,tho=true}')
    expect(normalizeCandleSymbol('SPY{=1m,tho=true}')).toBe(candleSymbol('SPY', '1m'))
    expect(normalizeCandleSymbol('SPY{=15m,tho=true}')).toBe(candleSymbol('SPY', '15m'))
  })
})
