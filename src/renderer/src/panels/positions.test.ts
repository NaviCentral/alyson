import { describe, expect, it } from 'vitest'
import type { Position, Quote } from '../../../shared/broker'
import { livePrice, parseOcc, positionFigures, sortPositions } from './positions'

const stock = (fields: Partial<Position>): Position => ({
  account: '5WT00001',
  symbol: 'AAPL',
  streamerSymbol: 'AAPL',
  underlying: 'AAPL',
  instrumentType: 'Equity',
  quantity: 100,
  multiplier: 1,
  averageOpenPrice: 200,
  closePrice: 210,
  mark: 212,
  ...fields
})

const option = (fields: Partial<Position>): Position =>
  stock({
    symbol: 'SPY   270618C00600000',
    streamerSymbol: '.SPY270618C600',
    underlying: 'SPY',
    instrumentType: 'Equity Option',
    multiplier: 100,
    ...fields
  })

const quote = (fields: Partial<Quote>): Quote => ({
  symbol: 'AAPL',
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

describe('position profit and loss', () => {
  it('long stock', () => {
    expect(positionFigures(stock({}), 215)).toEqual({
      dayPnl: 500,
      totalPnl: 1500,
      returnPct: 7.5
    })
  })

  it('short stock gains as the price falls', () => {
    const figures = positionFigures(
      stock({ quantity: -50, averageOpenPrice: 100, closePrice: 92 }),
      90
    )
    expect(figures.totalPnl).toBe(500)
    expect(figures.dayPnl).toBe(100)
    expect(figures.returnPct).toBe(10)
  })

  it('short stock loses as the price rises', () => {
    const figures = positionFigures(stock({ quantity: -50, averageOpenPrice: 100 }), 110)
    expect(figures.totalPnl).toBe(-500)
    expect(figures.returnPct).toBe(-10)
  })

  it('long option counts each contract as the multiplier times the per-share price', () => {
    const figures = positionFigures(
      option({ quantity: 3, averageOpenPrice: 4, closePrice: 5 }),
      5.5
    )
    expect(figures.totalPnl).toBeCloseTo(450)
    expect(figures.dayPnl).toBeCloseTo(150)
    expect(figures.returnPct).toBeCloseTo(37.5)
  })

  it('short option keeps the credit as the price decays', () => {
    const figures = positionFigures(
      option({ quantity: -2, averageOpenPrice: 2, closePrice: 1.2 }),
      0.5
    )
    expect(figures.totalPnl).toBeCloseTo(300)
    expect(figures.dayPnl).toBeCloseTo(140)
    expect(figures.returnPct).toBeCloseTo(75)
  })

  it('short option loses more than the credit when the price runs', () => {
    const figures = positionFigures(option({ quantity: -1, averageOpenPrice: 2 }), 5)
    expect(figures.totalPnl).toBeCloseTo(-300)
    expect(figures.returnPct).toBeCloseTo(-150)
  })

  it('shows nothing without a price, a close or a cost basis', () => {
    expect(positionFigures(stock({}), null)).toEqual({
      dayPnl: null,
      totalPnl: null,
      returnPct: null
    })
    expect(positionFigures(stock({ closePrice: null }), 215).dayPnl).toBeNull()
    expect(positionFigures(stock({ averageOpenPrice: 0 }), 215)).toEqual({
      dayPnl: 500,
      totalPnl: null,
      returnPct: null
    })
  })
})

describe('live price', () => {
  it('takes the middle of the market', () => {
    expect(livePrice(quote({ bid: 1.1, ask: 1.3, last: 0.9 }), 1)).toBeCloseTo(1.2)
  })

  it('counts a zero bid, as on a far out-of-the-money option', () => {
    expect(livePrice(quote({ bid: 0, ask: 0.1 }), 0.5)).toBeCloseTo(0.05)
  })

  it('falls back to the last trade, then the broker mark', () => {
    expect(livePrice(quote({ bid: 2, ask: null, last: 2.05 }), 1)).toBe(2.05)
    expect(livePrice(quote({ bid: 3, ask: 2, last: null }), 1.5)).toBe(1.5)
    expect(livePrice(quote({ bid: NaN, ask: NaN, last: NaN }), 1.5)).toBe(1.5)
    expect(livePrice(undefined, 1.5)).toBe(1.5)
    expect(livePrice(undefined, null)).toBeNull()
  })
})

describe('option symbols', () => {
  it('reads an OCC symbol', () => {
    expect(parseOcc('SPY   270618C00600000')).toEqual({
      root: 'SPY',
      expiration: '2027-06-18',
      right: 'C',
      strike: 600
    })
    expect(parseOcc('SPXW  270618P04025500')).toMatchObject({ root: 'SPXW', strike: 4025.5 })
    expect(parseOcc('AAPL1 270618P00000500')).toMatchObject({ root: 'AAPL1', strike: 0.5 })
    expect(parseOcc('AAPL')).toBeNull()
  })

  it('groups options after their underlying stock', () => {
    const sorted = sortPositions([
      option({ symbol: 'SPY   270618P00500000' }),
      stock({ symbol: 'TSLA', underlying: 'TSLA' }),
      option({}),
      stock({ symbol: 'SPY', underlying: 'SPY' }),
      stock({})
    ])
    expect(sorted.map((p) => p.symbol)).toEqual([
      'AAPL',
      'SPY',
      'SPY   270618C00600000',
      'SPY   270618P00500000',
      'TSLA'
    ])
  })
})
