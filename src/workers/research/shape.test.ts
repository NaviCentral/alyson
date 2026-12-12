import { describe, expect, it } from 'vitest'
import type { Greeks, OptionChain, OptionStrike, Position, Quote } from '../../shared/broker'
import type { Bar } from '../../shared/chart'
import { dateToTime } from '../../shared/market'
import {
  findExpiration,
  shapeChain,
  shapeDailyBars,
  shapeIntradayBars,
  shapeOptionQuotes,
  shapePortfolio,
  shapeQuotes,
  strikesNear,
  toWeeks
} from './shape'

const NOW = Date.parse('2026-12-11T20:30:00Z')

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
  time: NOW,
  ...fields
})

const day = (date: string, close: number, fields: Partial<Bar> = {}): Bar => ({
  time: dateToTime(date),
  open: close - 1,
  high: close + 2,
  low: close - 2,
  close,
  volume: 1000,
  ...fields
})

describe('shapeQuotes', () => {
  it('gives the latest trade with its session and the change from the close before it', () => {
    const text = shapeQuotes(
      ['SPY', 'NOPE'],
      [
        quote({
          last: 705.7,
          lastTime: Date.parse('2026-12-11T21:15:00Z'),
          lastExtended: true,
          prevClose: 700,
          prevCloseDate: '2026-12-10',
          dayClose: 705.29,
          dayDate: '2026-12-11',
          bid: 705.6,
          ask: 705.75,
          dayVolume: 54_200_000
        })
      ],
      NOW,
      () => new Map()
    )
    const [line, missing] = text.split('\n')
    expect(JSON.parse(line)).toEqual({
      symbol: 'SPY',
      last: 705.7,
      session: 'After hours',
      traded: 'Fri, Dec 11, 16:15 ET',
      change: 0.41,
      changePct: 0.06,
      fromClose: '705.29 on 2026-12-11',
      bid: 705.6,
      ask: 705.75,
      day: '2026-12-11',
      volume: 54_200_000
    })
    expect(missing).toMatch(/No quote arrived for NOPE/)
  })

  it('leaves out what the quote does not have', () => {
    const fields = JSON.parse(shapeQuotes(['SPY'], [quote({ bid: 1.5 })], NOW, () => new Map()))
    expect(fields).toEqual({ symbol: 'SPY', bid: 1.5 })
  })
})

describe('shapeDailyBars', () => {
  it('summarises the range and lists each session', () => {
    const bars = [
      day('2026-12-09', 100),
      day('2026-12-10', 110, { high: 120 }),
      day('2026-12-11', 105)
    ]
    expect(shapeDailyBars('SPY', '5D', bars).split('\n')).toEqual([
      'SPY, 5D: 3 sessions from 2026-12-09 to 2026-12-11. Close 100 to 105 (+5%). High 120 on 2026-12-10, low 98 on 2026-12-09.',
      'date,open,high,low,close,volume',
      '2026-12-09,99,102,98,100,1000',
      '2026-12-10,109,120,108,110,1000',
      '2026-12-11,104,107,103,105,1000'
    ])
  })

  it('lists long ranges by week', () => {
    const bars = Array.from({ length: 300 }, (_, i) => {
      const date = new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString().slice(0, 10)
      return day(date, 100 + i)
    }).filter((b) => ![0, 6].includes(new Date(b.time * 1000).getUTCDay()))
    const rows = shapeDailyBars('SPY', '1Y', bars).split('\n')
    expect(rows[0]).toMatch(/Listed by week/)
    expect(rows.length - 2).toBe(toWeeks(bars).length)
    expect(rows.length).toBeLessThan(50)
  })
})

describe('toWeeks', () => {
  it('folds a week into one bar dated by its first session', () => {
    const weeks = toWeeks([
      day('2026-12-08', 100, { high: 130, volume: 10 }),
      day('2026-12-09', 101, { low: 50, volume: 20 }),
      day('2026-12-14', 102)
    ])
    expect(weeks).toEqual([
      {
        date: '2026-12-08',
        bar: {
          time: dateToTime('2026-12-08'),
          open: 99,
          high: 130,
          low: 50,
          close: 101,
          volume: 30
        }
      },
      { date: '2026-12-14', bar: day('2026-12-14', 102) }
    ])
  })
})

describe('shapeIntradayBars', () => {
  it('labels bars in Eastern time and keeps only the latest', () => {
    const start = Date.parse('2026-12-11T14:30:00Z') / 1000
    const bars: Bar[] = Array.from({ length: 305 }, (_, i) => ({
      time: start + i * 60,
      open: 1,
      high: 2,
      low: 0.5,
      close: 1.5,
      volume: 10
    }))
    const rows = shapeIntradayBars('SPY', '1m', bars, false).split('\n')
    expect(rows[0]).toMatch(/305 from 12\/11 09:30 to 12\/11 14:34; only the last 300/)
    expect(rows[0]).toMatch(/earlier bars may be missing/)
    expect(rows[2]).toBe('12/11 09:35,1,2,0.5,1.5,10')
    expect(rows).toHaveLength(302)
  })
})

const strike = (price: number): OptionStrike => ({
  strike: price,
  call: `SPY C${price}`,
  put: `SPY P${price}`,
  callStreamer: `.SPYC${price}`,
  putStreamer: `.SPYP${price}`
})

const CHAIN: OptionChain = {
  underlying: 'SPY',
  multiplier: 100,
  expirations: [
    {
      date: '2026-12-14',
      daysToExpiration: 3,
      type: 'Weekly',
      settlement: 'PM',
      strikes: [700, 705, 710, 715, 720].map(strike)
    },
    {
      date: '2026-12-18',
      daysToExpiration: 7,
      type: 'Regular',
      settlement: 'PM',
      strikes: [690, 710].map(strike)
    }
  ]
}

describe('option shaping', () => {
  it('lists expirations with their strike ranges', () => {
    expect(shapeChain(CHAIN).split('\n').slice(1, 3)).toEqual([
      '2026-12-14 3d Weekly PM 700-720 (5 strikes)',
      '2026-12-18 7d Regular PM 690-710 (2 strikes)'
    ])
  })

  it('finds the expiration asked for, or says which there are', () => {
    expect(findExpiration(CHAIN, undefined)).toBe(CHAIN.expirations[0])
    expect(findExpiration(CHAIN, '2026-12-18')).toBe(CHAIN.expirations[1])
    expect(findExpiration(CHAIN, '2026-12-15')).toMatch(/nearest are 2026-12-14, 2026-12-18/)
  })

  it('picks the strikes nearest the price, lowest first', () => {
    const strikes = CHAIN.expirations[0].strikes
    expect(strikesNear(strikes, 712, 3).map((s) => s.strike)).toEqual([705, 710, 715])
    expect(strikesNear(strikes, null, 3).map((s) => s.strike)).toEqual([705, 710, 715])
  })

  it('puts each strike on one row with both sides, IV in percent', () => {
    const greeks: Greeks = {
      symbol: '.SPYC710',
      price: 4.1,
      volatility: 0.1834,
      delta: 0.52,
      gamma: 0.03,
      theta: -0.41,
      vega: 0.2,
      rho: 0.01,
      time: NOW
    }
    const rows = shapeOptionQuotes(
      'SPY',
      CHAIN.expirations[0],
      712,
      [strike(710)],
      [quote({ symbol: '.SPYC710', bid: 4, ask: 4.2 })],
      [greeks]
    ).split('\n')
    expect(rows[2]).toBe('710,4,4.2,0.52,-0.41,18.34,,,,,')
  })
})

describe('shapePortfolio', () => {
  const position = (fields: Partial<Position>): Position => ({
    account: 'Swing …0001',
    symbol: 'AAPL',
    streamerSymbol: 'AAPL',
    underlying: 'AAPL',
    instrumentType: 'Equity',
    quantity: 100,
    multiplier: 1,
    averageOpenPrice: 180,
    closePrice: 190,
    mark: 195,
    ...fields
  })

  it('gives balances and each position with its profit and loss in dollars', () => {
    const text = shapePortfolio([
      {
        account: 'Swing …0001',
        balance: {
          account: 'Swing …0001',
          netLiquidatingValue: 25_000,
          cash: null,
          equityBuyingPower: 8_000,
          derivativeBuyingPower: null,
          updatedAt: null
        },
        positions: [
          position({}),
          position({
            symbol: 'QQQ   270618P00450000',
            instrumentType: 'Equity Option',
            quantity: -2,
            multiplier: 100,
            averageOpenPrice: 5,
            closePrice: 4.5,
            mark: 4
          })
        ]
      }
    ]).split('\n')
    expect(rows(text)).toEqual([
      'Account "Swing …0001": net liquidating value 25000, equity buying power 8000.',
      'AAPL,Equity,100,180,195,+500,+1500',
      // Short two puts sold at 5.00 and now 4.00: a gain.
      'QQQ 270618P00450000,Equity Option,-2,5,4,+100,+200'
    ])
  })

  it('says when no broker is connected', () => {
    expect(shapePortfolio([])).toMatch(/no broker is connected/)
  })
})

const rows = (lines: string[]): string[] => lines.filter((l) => !/^(Positions|symbol,)/.test(l))
