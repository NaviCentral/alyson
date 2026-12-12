import { describe, expect, it } from 'vitest'
import { cleanSubscriptions, SubscriptionSet } from './subscriptions'

const NOW = Date.parse('2026-12-11T20:00:00Z')

describe('cleanSubscriptions', () => {
  it('keeps well-formed subscriptions and drops anything else a window sends', () => {
    const subs = cleanSubscriptions(
      [
        { kind: 'quote', symbol: 'AAPL' },
        { kind: 'greeks', symbol: '.SPY230731C393' },
        { kind: 'candles', symbol: 'SPY', period: '5m', from: NOW - 86_400_000 },
        { kind: 'quote', symbol: 'aapl; DROP' },
        { kind: 'order', symbol: 'AAPL' },
        { kind: 'candles', symbol: 'SPY', period: '7m', from: NOW },
        { kind: 'candles', symbol: 'SPY', period: '1m', from: NOW + 60_000 },
        { kind: 'candles', symbol: 'SPY', period: '1m', from: Number.NaN },
        null,
        'AAPL'
      ],
      NOW
    )
    expect(subs).toEqual([
      { kind: 'quote', symbol: 'AAPL' },
      { kind: 'greeks', symbol: '.SPY230731C393' },
      { kind: 'candles', symbol: 'SPY', period: '5m', from: NOW - 86_400_000 }
    ])
  })

  it('caps candle subscriptions, which the stream limits to 100 in all', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      kind: 'candles',
      symbol: `S${i}`,
      period: '1m',
      from: NOW - 1000
    }))
    expect(cleanSubscriptions(many, NOW)).toHaveLength(20)
  })
})

describe('SubscriptionSet', () => {
  it('merges sources and reports a change only when the merged set changes', () => {
    const set = new SubscriptionSet()
    expect(set.set('window:1', [{ kind: 'quote', symbol: 'SPY' }])).toBe(true)
    // A second window watching the same symbol costs nothing more.
    expect(set.set('window:2', [{ kind: 'quote', symbol: 'SPY' }])).toBe(false)
    expect(set.union()).toEqual([{ kind: 'quote', symbol: 'SPY' }])
    // The symbol stays while one window still watches it.
    expect(set.remove('window:1')).toBe(false)
    expect(set.remove('window:2')).toBe(true)
    expect(set.union()).toEqual([])
  })
})
