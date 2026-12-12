import { describe, expect, it } from 'vitest'
import type { Quote } from './broker'
import { inRegularHours, sessionPrice } from './quotes'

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

// Eastern times in December, UTC-5.
const at = (date: string, time: string): number => Date.parse(`${date}T${time}:00-05:00`)
const closes: Record<string, number> = { '2026-12-11': 703.5 }
const closeBefore = (date: string): number | null => closes[date] ?? null

describe('sessionPrice', () => {
  it('shows the last trade against the previous close while the session trades', () => {
    const q = quote({
      last: 706,
      lastDate: '2026-12-14',
      prevClose: 705.29,
      prevCloseDate: '2026-12-11'
    })
    const result = sessionPrice(q, at('2026-12-14', '10:15'), closeBefore)
    expect(result).toMatchObject({ price: 706, session: '2026-12-14', live: true })
    expect(result!.change).toBeCloseTo(0.1007, 3)
  })

  it('shows the latest close and its own change once the stream has moved to the next day', () => {
    // Seen on Tastytrade at 8:30 p.m. Eastern on 2026-12-11: the stream's day was already
    // Monday, with Friday's close as the previous close and an after-hours last trade.
    const q = quote({
      last: 705.7,
      lastDate: '2026-12-14',
      prevClose: 705.29,
      prevCloseDate: '2026-12-11'
    })
    const result = sessionPrice(q, at('2026-12-11', '20:30'), (date) =>
      date === '2026-12-11' ? 703.5 : null
    )
    expect(result).toMatchObject({ price: 705.29, session: '2026-12-11', live: false })
    expect(result!.change).toBeCloseTo(0.2544, 3)
  })

  it('leaves pre-market trades out and shows the previous session', () => {
    const q = quote({
      last: 710,
      lastDate: '2026-12-14',
      prevClose: 705.29,
      prevCloseDate: '2026-12-11'
    })
    expect(sessionPrice(q, at('2026-12-14', '08:00'), closeBefore)).toMatchObject({
      price: 705.29,
      session: '2026-12-11',
      live: false
    })
  })

  it('uses the official close after the session, before the stream moves on', () => {
    const q = quote({
      last: 705.7,
      lastDate: '2026-12-11',
      dayClose: 705.29,
      prevClose: 703.5,
      prevCloseDate: '2026-12-10'
    })
    expect(sessionPrice(q, at('2026-12-11', '16:30'), closeBefore)).toMatchObject({
      price: 705.29,
      session: '2026-12-11',
      live: false
    })
  })

  it('takes an undated quote as it comes', () => {
    const q = quote({ last: 100, prevClose: 99 })
    expect(sessionPrice(q, at('2026-12-12', '12:00'), closeBefore)).toMatchObject({
      price: 100,
      live: true
    })
  })

  it('has nothing to show without a quote or a price', () => {
    expect(sessionPrice(undefined, at('2026-12-14', '10:00'), closeBefore)).toBeNull()
    expect(
      sessionPrice(quote({ lastDate: '2026-12-14' }), at('2026-12-14', '10:00'), closeBefore)
    ).toBeNull()
  })
})

describe('inRegularHours', () => {
  it('is weekdays from 9:30 to 4:00 Eastern', () => {
    expect(inRegularHours(at('2026-12-14', '09:29'))).toBe(false)
    expect(inRegularHours(at('2026-12-14', '09:30'))).toBe(true)
    expect(inRegularHours(at('2026-12-14', '15:59'))).toBe(true)
    expect(inRegularHours(at('2026-12-14', '16:00'))).toBe(false)
    expect(inRegularHours(at('2026-12-12', '12:00'))).toBe(false)
  })
})
