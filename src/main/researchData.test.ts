import { describe, expect, it } from 'vitest'
import type { Account, Balance, Position, Subscription } from '../shared/broker'
import {
  accountLabel,
  HeldSubscriptions,
  portfolioForResearch,
  scrubAccounts
} from './researchData'

// Made-up account numbers in the broker's format.
const ACCOUNTS: Account[] = [
  { number: '5XX00001', name: 'Swing', suffix: '0001', type: 'Individual', margin: true },
  { number: '5XX00002', name: '', suffix: '0002', type: 'Roth IRA', margin: false },
  // A nickname that repeats the number.
  { number: '5XX00003', name: 'Main 5XX00003', suffix: '0003', type: 'Individual', margin: true }
]

const balance = (account: string): Balance => ({
  account,
  netLiquidatingValue: 25_000,
  cash: 4_000,
  equityBuyingPower: 8_000,
  derivativeBuyingPower: 4_000,
  updatedAt: 1_700_000_000_000
})

const position = (account: string, fields: Partial<Position> = {}): Position => ({
  account,
  symbol: 'AAPL',
  streamerSymbol: 'AAPL',
  underlying: 'AAPL',
  instrumentType: 'Equity',
  quantity: 10,
  multiplier: 1,
  averageOpenPrice: 180,
  closePrice: 190,
  mark: 195,
  ...fields
})

describe('portfolioForResearch', () => {
  const read = ACCOUNTS.map((a) => ({
    balance: balance(a.number),
    positions: [
      position(a.number),
      position(a.number, { symbol: 'SPY   270618C00600000', instrumentType: 'Equity Option' })
    ]
  }))
  const out = portfolioForResearch(ACCOUNTS, read)

  it('never lets a full account number through, in any field', () => {
    const text = JSON.stringify(out)
    for (const a of ACCOUNTS) expect(text).not.toContain(a.number)
  })

  it('names each account by its name, or else its type, and the last four characters', () => {
    expect(out.map((a) => a.account)).toEqual(['Swing …0001', 'Roth IRA …0002', 'Main 0003 …0003'])
    expect(out[0].balance?.account).toBe('Swing …0001')
    expect(out[1].positions.map((p) => p.account)).toEqual(['Roth IRA …0002', 'Roth IRA …0002'])
  })

  it('keeps the figures Claude needs', () => {
    expect(out[0].balance).toMatchObject({ netLiquidatingValue: 25_000, cash: 4_000 })
    expect(out[0].positions[1]).toMatchObject({
      symbol: 'SPY   270618C00600000',
      quantity: 10,
      averageOpenPrice: 180,
      mark: 195
    })
  })

  it('drops fields it does not know, should the broker types grow one holding the number', () => {
    const extra = { ...balance('5XX00001'), accountNumber: '5XX00001' } as Balance
    const [account] = portfolioForResearch(ACCOUNTS.slice(0, 1), [
      { balance: extra, positions: [{ ...position('5XX00001'), owner: '5XX00001' } as Position] }
    ])
    expect(JSON.stringify(account)).not.toContain('5XX00001')
  })

  it('handles an account whose balance could not be read', () => {
    const [account] = portfolioForResearch(ACCOUNTS.slice(0, 1), [{ balance: null, positions: [] }])
    expect(account).toEqual({ account: 'Swing …0001', balance: null, positions: [] })
  })
})

describe('accountLabel and scrubAccounts', () => {
  it('leaves out the tail of a number too short to hide', () => {
    expect(accountLabel({ ...ACCOUNTS[0], number: '1234' })).toBe('Swing')
  })

  it('replaces numbers quoted in an error message', () => {
    expect(scrubAccounts('GET /accounts/5XX00002/positions failed (502)', ACCOUNTS)).toBe(
      'GET /accounts/Roth IRA …0002/positions failed (502)'
    )
  })
})

describe('HeldSubscriptions', () => {
  const quote = (symbol: string): Subscription => ({ kind: 'quote', symbol })
  const candle = (symbol: string): Subscription => ({
    kind: 'candles',
    symbol,
    period: '5m',
    from: 0
  })

  it('subscribes what is new, keeps what is still asked about and drops the rest', () => {
    let now = 0
    const sent: string[][] = []
    const held = new HeldSubscriptions(
      (subs) => sent.push(subs.map((s) => s.symbol)),
      2,
      () => now
    )
    held.use([quote('SPY'), quote('QQQ')])
    held.use([quote('SPY')])
    now = 60_000
    held.use([quote('SPY')])
    held.sweep(30_000)
    expect(sent).toEqual([['SPY', 'QQQ'], ['SPY']])
    expect(held.size).toBe(1)
  })

  it('holds only the most recently used candle series', () => {
    let now = 0
    const sent: string[][] = []
    const held = new HeldSubscriptions(
      (subs) => sent.push(subs.map((s) => s.symbol)),
      2,
      () => now
    )
    held.use([candle('A')])
    now = 1
    held.use([candle('B')])
    now = 2
    held.use([candle('C'), quote('SPY')])
    expect(sent.at(-1)).toEqual(['B', 'C', 'SPY'])
  })
})
