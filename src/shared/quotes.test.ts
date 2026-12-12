import { describe, expect, it } from 'vitest'
import type { Quote } from './broker'
import { sessionPrice, tradeSession, tradingSession } from './quotes'

const quote = (fields: Partial<Quote>): Quote => ({
  symbol: 'SPY',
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
  time: 0,
  ...fields
})

// Eastern times in December, UTC-5. 2026-12-11 is a Friday.
const at = (date: string, time: string): number => Date.parse(`${date}T${time}:00-05:00`)
const history = new Map([
  ['2026-12-09', 701],
  ['2026-12-10', 703.5]
])

describe('sessionPrice', () => {
  it('shows a regular-hours trade against the previous close', () => {
    const q = quote({
      last: 706,
      lastTime: at('2026-12-14', '10:14'),
      dayDate: '2026-12-14',
      prevClose: 705.29,
      prevCloseDate: '2026-12-11'
    })
    const result = sessionPrice(q, at('2026-12-14', '10:15'), history)
    expect(result).toMatchObject({
      price: 706,
      base: 705.29,
      baseDate: '2026-12-11',
      session: 'regular',
      live: true
    })
    expect(result!.change).toBeCloseTo(0.1007, 3)
  })

  it('measures an after-hours trade from that day’s close', () => {
    const q = quote({
      last: 705.7,
      lastTime: at('2026-12-11', '16:45'),
      dayDate: '2026-12-11',
      dayClose: 705.29,
      prevClose: 703.5,
      prevCloseDate: '2026-12-10'
    })
    const result = sessionPrice(q, at('2026-12-11', '16:50'), history)
    expect(result).toMatchObject({ price: 705.7, base: 705.29, session: 'after', live: true })
    expect(result!.change).toBeCloseTo(0.0581, 3)
  })

  it('counts a trade flagged as extended but timed before the close as after hours', () => {
    // As seen on Tastytrade just after midnight Eastern on Saturday 2026-12-12: the stream's day
    // was already Monday, with Friday's close as the previous close, and the last trade was
    // flagged as extended hours but timed 15:52:11.
    const q = quote({
      last: 705.7,
      lastTime: Date.parse('2026-12-11T15:52:11-05:00'),
      lastExtended: true,
      dayDate: '2026-12-14',
      prevClose: 705.29,
      prevCloseDate: '2026-12-11'
    })
    const result = sessionPrice(q, at('2026-12-12', '00:22'), history)
    expect(result).toMatchObject({
      price: 705.7,
      base: 705.29,
      baseDate: '2026-12-11',
      session: 'after',
      live: false
    })
    expect(result!.change).toBeCloseTo(0.0581, 3)
  })

  it('measures pre-market and overnight trades from the last close before them', () => {
    const monday = quote({
      last: 710,
      dayDate: '2026-12-14',
      prevClose: 705.29,
      prevCloseDate: '2026-12-11'
    })
    const traded = (date: string, time: string, closes = history): unknown =>
      sessionPrice({ ...monday, lastTime: at(date, time) }, at(date, time) + 60_000, closes)
    expect(traded('2026-12-14', '08:00')).toMatchObject({
      base: 705.29,
      session: 'pre',
      live: true
    })
    // Sunday night, and early on Tuesday after Monday's close.
    expect(traded('2026-12-13', '21:00')).toMatchObject({ base: 705.29, session: 'overnight' })
    const withMonday = new Map([...history, ['2026-12-14', 709]])
    expect(traded('2026-12-15', '02:00', withMonday)).toMatchObject({
      base: 709,
      baseDate: '2026-12-14',
      session: 'overnight',
      live: true
    })
  })

  it('falls back to the close before when the day’s own close is not out yet', () => {
    const q = quote({
      last: 705.7,
      lastTime: at('2026-12-11', '16:05'),
      dayDate: '2026-12-11',
      dayClose: null,
      prevClose: 703.5,
      prevCloseDate: '2026-12-10'
    })
    expect(sessionPrice(q, at('2026-12-11', '16:06'), history)).toMatchObject({
      base: 703.5,
      baseDate: '2026-12-10'
    })
  })

  it('uses daily history for a close the stream does not hold', () => {
    const q = quote({ last: 704, lastTime: at('2026-12-11', '10:00') })
    expect(sessionPrice(q, at('2026-12-11', '10:01'), history)).toMatchObject({
      base: 703.5,
      baseDate: '2026-12-10'
    })
  })

  it('is not live once the session the trade came from has ended', () => {
    const q = quote({ last: 705, lastTime: at('2026-12-11', '15:59'), prevClose: 703.5 })
    expect(sessionPrice(q, at('2026-12-11', '16:01'), history)?.live).toBe(false)
    // The same session a day later is a different one.
    expect(sessionPrice(q, at('2026-12-14', '15:30'), history)?.live).toBe(false)
  })

  it('takes a quote that does not say when it traded as it comes', () => {
    const q = quote({ last: 100, prevClose: 99 })
    expect(sessionPrice(q, at('2026-12-12', '12:00'), history)).toMatchObject({
      price: 100,
      base: 99,
      session: null,
      live: true
    })
  })

  it('has nothing to show without a quote or a price', () => {
    expect(sessionPrice(undefined, at('2026-12-14', '10:00'), history)).toBeNull()
    expect(
      sessionPrice(quote({ dayDate: '2026-12-14' }), at('2026-12-14', '10:00'), history)
    ).toBeNull()
  })
})

describe('tradingSession', () => {
  it('names the US equity sessions, Eastern', () => {
    const cases: [string, string, ReturnType<typeof tradingSession>][] = [
      ['2026-12-14', '03:59', 'overnight'],
      ['2026-12-14', '04:00', 'pre'],
      ['2026-12-14', '09:29', 'pre'],
      ['2026-12-14', '09:30', 'regular'],
      ['2026-12-14', '15:59', 'regular'],
      ['2026-12-14', '16:00', 'after'],
      ['2026-12-14', '19:59', 'after'],
      ['2026-12-14', '20:00', 'overnight'],
      ['2026-12-11', '20:00', null],
      ['2026-12-12', '12:00', null],
      ['2026-12-13', '19:59', null],
      ['2026-12-13', '20:00', 'overnight']
    ]
    for (const [date, time, session] of cases) expect(tradingSession(at(date, time))).toBe(session)
  })
})

describe('tradeSession', () => {
  it('follows the extended-hours flag where the source gives one', () => {
    const cases: [string, string, boolean | null, ReturnType<typeof tradeSession>][] = [
      ['2026-12-11', '15:52', null, 'regular'],
      ['2026-12-11', '15:52', true, 'after'],
      ['2026-12-11', '16:00', false, 'regular'],
      ['2026-12-11', '20:01', true, 'after'],
      ['2026-12-12', '12:00', true, 'after'],
      ['2026-12-12', '12:00', null, null],
      ['2026-12-14', '08:00', true, 'pre'],
      ['2026-12-15', '02:00', true, 'overnight']
    ]
    for (const [date, time, extended, session] of cases) {
      expect(tradeSession(at(date, time), extended)).toBe(session)
    }
  })
})
