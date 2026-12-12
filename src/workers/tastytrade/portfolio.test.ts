import { describe, expect, it } from 'vitest'
import { TastytradeError, type TastytradeClient } from './client'
import {
  lookupStreamerSymbols,
  LOOKUP_BATCH,
  readBalances,
  readPositions,
  toPositions,
  type CurrentPosition,
  type StreamerCache
} from './portfolio'

type Query = Record<string, unknown> | undefined
type Answer = (path: string, query: Query) => unknown

// A client that answers from a function and records what was asked and hidden.
function fakeClient(answer: Answer): {
  client: TastytradeClient
  calls: { path: string; query: Query }[]
  hidden: string[]
} {
  const calls: { path: string; query: Query }[] = []
  const hidden: string[] = []
  const client = {
    hide: (value: string) => hidden.push(value),
    get: async (path: string, query?: Query) => {
      calls.push({ path, query })
      return answer(path, query)
    }
  } as unknown as TastytradeClient
  return { client, calls, hidden }
}

const SPY_CALL = 'SPY   270618C00600000'
const QQQ_PUT = 'QQQ   270618P00450500'

const position = (fields: Partial<CurrentPosition>): CurrentPosition => ({
  'account-number': '5WT00001',
  symbol: 'AAPL',
  'instrument-type': 'Equity',
  'underlying-symbol': 'AAPL',
  quantity: '100',
  'quantity-direction': 'Long',
  multiplier: 1,
  'average-open-price': '288.7',
  'close-price': '282.48',
  'average-daily-market-close-price': '282.48',
  mark: '28510.0',
  'mark-price': '285.10',
  ...fields
})

describe('Tastytrade balances', () => {
  it('reads the balance object and turns its decimal strings into numbers', async () => {
    const { client, calls, hidden } = fakeClient(() => ({
      'account-number': '5WT00001',
      'cash-balance': '7218.997',
      'net-liquidating-value': '32520.734',
      'equity-buying-power': '45657.048',
      'derivative-buying-power': '22828.524',
      'day-trading-buying-power': '0.0',
      'updated-at': '2026-06-08T01:10:30.928+00:00'
    }))
    await expect(readBalances(client, '5WT00001')).resolves.toEqual({
      account: '5WT00001',
      netLiquidatingValue: 32520.734,
      cash: 7218.997,
      equityBuyingPower: 45657.048,
      derivativeBuyingPower: 22828.524,
      updatedAt: Date.UTC(2026, 5, 8, 1, 10, 30, 928)
    })
    expect(calls[0].path).toBe('/accounts/5WT00001/balances')
    expect(hidden).toContain('5WT00001')
  })

  it('leaves missing or malformed values empty rather than zero', async () => {
    const { client } = fakeClient(() => ({ 'cash-balance': '', 'net-liquidating-value': 'n/a' }))
    await expect(readBalances(client, '5WT00001')).resolves.toMatchObject({
      netLiquidatingValue: null,
      cash: null,
      equityBuyingPower: null,
      updatedAt: null
    })
  })
})

describe('Tastytrade positions', () => {
  it('maps a long stock, with the per-unit mark price', () => {
    expect(toPositions('5WT00001', [position({})])).toEqual([
      {
        account: '5WT00001',
        symbol: 'AAPL',
        streamerSymbol: 'AAPL',
        underlying: 'AAPL',
        instrumentType: 'Equity',
        quantity: 100,
        multiplier: 1,
        averageOpenPrice: 288.7,
        closePrice: 282.48,
        mark: 285.1
      }
    ])
  })

  it('makes a short negative whether or not its quantity already is', () => {
    const [unsigned, signed] = toPositions('5WT00001', [
      position({ symbol: 'TSLA', quantity: '50', 'quantity-direction': 'Short' }),
      position({ symbol: 'NVDA', quantity: '-30', 'quantity-direction': 'Short' })
    ])
    expect(unsigned.quantity).toBe(-50)
    expect(signed.quantity).toBe(-30)
  })

  it('falls back to the quantity sign when the direction is missing', () => {
    const [p] = toPositions('5WT00001', [position({ quantity: '-5', 'quantity-direction': null })])
    expect(p.quantity).toBe(-5)
  })

  it('keeps fractional shares', () => {
    const [p] = toPositions('5WT00001', [position({ quantity: '0.25' })])
    expect(p.quantity).toBe(0.25)
  })

  it('maps an option with its multiplier and per-share prices', () => {
    const [p] = toPositions('5WT00001', [
      position({
        symbol: SPY_CALL,
        'instrument-type': 'Equity Option',
        'underlying-symbol': 'SPY',
        quantity: '2',
        'quantity-direction': 'Short',
        multiplier: 100,
        'average-open-price': '4.35',
        'close-price': '4.1',
        'average-daily-market-close-price': '4.1',
        mark: '-760.0',
        'mark-price': '3.8'
      })
    ])
    expect(p).toMatchObject({
      symbol: SPY_CALL,
      streamerSymbol: null,
      underlying: 'SPY',
      quantity: -2,
      multiplier: 100,
      averageOpenPrice: 4.35,
      closePrice: 4.1,
      mark: 3.8
    })
  })

  it('takes the day base from the daily cost basis, so a position opened today starts at its price', () => {
    const [p] = toPositions('5WT00001', [
      position({ 'close-price': '282.48', 'average-daily-market-close-price': '290.0' })
    ])
    expect(p.closePrice).toBe(290)
    const [old] = toPositions('5WT00001', [
      position({ 'average-daily-market-close-price': undefined })
    ])
    expect(old.closePrice).toBe(282.48)
  })

  it('drops closed and zero positions', () => {
    expect(
      toPositions('5WT00001', [
        position({ quantity: '0', 'quantity-direction': 'Zero' }),
        position({ quantity: '0.0', 'quantity-direction': 'Long' }),
        position({ quantity: '10', 'quantity-direction': 'Zero' }),
        position({ quantity: '' })
      ])
    ).toEqual([])
  })

  it('reads positions with marks and gives options their streamer symbols', async () => {
    const { client, calls, hidden } = fakeClient((path) =>
      path.endsWith('/positions')
        ? {
            items: [
              position({}),
              position({
                symbol: SPY_CALL,
                'instrument-type': 'Equity Option',
                'underlying-symbol': 'SPY',
                multiplier: 100
              })
            ]
          }
        : { items: [{ symbol: SPY_CALL, 'streamer-symbol': '.SPY270618C600' }] }
    )
    const positions = await readPositions(client, '5WT00001', new Map())
    expect(positions.map((p) => p.streamerSymbol)).toEqual(['AAPL', '.SPY270618C600'])
    expect(calls).toEqual([
      { path: '/accounts/5WT00001/positions', query: { 'include-marks': true } },
      { path: '/instruments/equity-options', query: { symbol: [SPY_CALL] } }
    ])
    expect(hidden).toContain('5WT00001')
  })

  it('makes no instrument request when there are no options', async () => {
    const { client, calls } = fakeClient(() => ({ items: [position({})] }))
    await readPositions(client, '5WT00001', new Map())
    expect(calls).toHaveLength(1)
  })
})

describe('Option streamer symbol lookup', () => {
  const answerAll: Answer = (_, query) => ({
    items: (query?.symbol as string[]).map((symbol) => ({
      symbol,
      'streamer-symbol': `.${symbol.replace(/\s+/, '')}`
    }))
  })

  it('looks up only what the cache lacks, once per symbol', async () => {
    const cache: StreamerCache = new Map([[SPY_CALL, '.SPY270618C600']])
    const { client, calls } = fakeClient(answerAll)
    await lookupStreamerSymbols(client, [SPY_CALL, QQQ_PUT, QQQ_PUT], cache)
    expect(calls).toHaveLength(1)
    expect(calls[0].query).toEqual({ symbol: [QQQ_PUT] })
    await lookupStreamerSymbols(client, [SPY_CALL, QQQ_PUT], cache)
    expect(calls).toHaveLength(1)
  })

  it('splits many symbols into batches', async () => {
    const symbols = Array.from(
      { length: LOOKUP_BATCH * 2 + 1 },
      (_, i) => `SPY   2706${String(10 + (i % 20)).padStart(2, '0')}C${String(i).padStart(8, '0')}`
    )
    const { client, calls } = fakeClient(answerAll)
    const cache = await lookupStreamerSymbols(client, symbols, new Map())
    expect(calls.map((c) => (c.query?.symbol as string[]).length)).toEqual([
      LOOKUP_BATCH,
      LOOKUP_BATCH,
      1
    ])
    expect(cache.size).toBe(symbols.length)
  })

  it('remembers a symbol Tastytrade does not return, so it is not asked for again', async () => {
    const { client, calls } = fakeClient(() => ({ items: [] }))
    const cache = await lookupStreamerSymbols(client, [SPY_CALL], new Map())
    expect(cache.get(SPY_CALL)).toBeNull()
    await lookupStreamerSymbols(client, [SPY_CALL], cache)
    expect(calls).toHaveLength(1)
  })

  it('tries again after a network failure but not after a refused request', async () => {
    const cache: StreamerCache = new Map()
    const down = fakeClient(() => {
      throw new TastytradeError('Could not reach Tastytrade', 'unavailable')
    })
    await lookupStreamerSymbols(down.client, [SPY_CALL], cache)
    expect(cache.has(SPY_CALL)).toBe(false)

    const refused = fakeClient(() => {
      throw new TastytradeError('Not found', 'failed', 404)
    })
    await lookupStreamerSymbols(refused.client, [SPY_CALL], cache)
    expect(cache.get(SPY_CALL)).toBeNull()
  })

  it('passes refused credentials on, so the session stops', async () => {
    const { client } = fakeClient(() => {
      throw new TastytradeError('Tastytrade did not accept the client secret', 'rejected', 401)
    })
    await expect(lookupStreamerSymbols(client, [SPY_CALL], new Map())).rejects.toMatchObject({
      kind: 'rejected'
    })
  })

  it('still returns the positions when the lookup fails', async () => {
    const { client } = fakeClient((path) => {
      if (path.endsWith('/positions')) {
        return {
          items: [position({ symbol: SPY_CALL, 'instrument-type': 'Equity Option' })]
        }
      }
      throw new TastytradeError('Could not reach Tastytrade', 'unavailable')
    })
    const [p] = await readPositions(client, '5WT00001', new Map())
    expect(p).toMatchObject({ symbol: SPY_CALL, streamerSymbol: null, mark: 285.1 })
  })
})
