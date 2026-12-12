import { describe, expect, it } from 'vitest'
import type { AlertRule } from '../shared/alerts'
import type { Quote } from '../shared/broker'
import { AlertEngine } from './alerts'

const rule = (changes: Partial<AlertRule> = {}): AlertRule => ({
  id: 'r1',
  symbol: 'SPY',
  condition: 'above',
  level: 600,
  price: 'last',
  once: false,
  active: true,
  createdAt: 0,
  ...changes
})

let time = 0
const quote = (last: number | null, changes: Partial<Quote> = {}): Quote => ({
  symbol: 'SPY',
  bid: last === null ? null : last - 0.01,
  ask: last === null ? null : last + 0.01,
  bidSize: 100,
  askSize: 100,
  last,
  lastSize: 100,
  dayVolume: null,
  dayOpen: null,
  dayHigh: null,
  dayLow: null,
  prevClose: null,
  time: ++time,
  ...changes
})

// Feeds last prices in order and returns the index of each one that fired.
function run(engine: AlertEngine, prices: Array<number | null>): number[] {
  const fired: number[] = []
  prices.forEach((p, i) => {
    if (engine.onQuote(quote(p)).length) fired.push(i)
  })
  return fired
}

const engineWith = (...rules: AlertRule[]): AlertEngine => {
  const engine = new AlertEngine()
  engine.setRules(rules)
  return engine
}

describe('AlertEngine', () => {
  it('fires when the price reaches the level from the other side', () => {
    expect(run(engineWith(rule()), [599, 599.5, 600, 601])).toEqual([2])
    expect(run(engineWith(rule()), [599, 600.5])).toEqual([1])
    expect(run(engineWith(rule({ condition: 'below', level: 580 })), [581, 580.5, 579.99])).toEqual(
      [2]
    )
    expect(run(engineWith(rule({ condition: 'below', level: 580 })), [581, 580])).toEqual([1])
  })

  it('reports the rule, the price that crossed and when', () => {
    const engine = engineWith(rule({ id: 'spy-600' }))
    engine.onQuote(quote(599.5))
    expect(engine.onQuote(quote(600.25, { time: 1_765_000_000_000 }))).toEqual([
      {
        ruleId: 'spy-600',
        symbol: 'SPY',
        condition: 'above',
        level: 600,
        price: 600.25,
        at: 1_765_000_000_000
      }
    ])
  })

  it('fires on the first price when the rule is set past its level', () => {
    // Then a repeating rule waits for the price to go back and come through again.
    expect(run(engineWith(rule()), [605, 606, 600, 599.9, 600])).toEqual([0, 4])
    expect(run(engineWith(rule()), [600, 600])).toEqual([0])
    expect(run(engineWith(rule({ condition: 'below', level: 580 })), [570, 575])).toEqual([0])
  })

  it('checks a new rule against the quote already held, when it is set', () => {
    // After hours a quote may not change again for hours.
    const engine = new AlertEngine()
    const held = (symbol: string): Quote | undefined =>
      symbol === 'SPY' ? quote(705.7) : undefined
    expect(
      engine.setRules(
        [rule({ id: 'a', level: 704 }), rule({ id: 'b', level: 706 }), rule({ symbol: 'QQQ' })],
        held,
        1_765_000_000_000
      )
    ).toEqual([
      {
        ruleId: 'a',
        symbol: 'SPY',
        condition: 'above',
        level: 704,
        price: 705.7,
        at: 1_765_000_000_000
      }
    ])
    // The same rules again, or with one more, do not fire it twice.
    expect(engine.setRules([rule({ id: 'a', level: 704 })], held)).toEqual([])
    expect(
      engine.setRules([rule({ id: 'a', level: 704 }), rule({ id: 'c', level: 700 })], held)
    ).toMatchObject([{ ruleId: 'c' }])
  })

  it('fires a one-time rule once', () => {
    const engine = engineWith(rule({ once: true }))
    expect(run(engine, [599, 600, 590, 601, 590, 602])).toEqual([1])
    // A rule set sent before the main process switched it off does not bring it back.
    engine.setRules([rule({ once: true })])
    expect(run(engine, [590, 601])).toEqual([])
  })

  it('fires a one-time rule again once it has been switched off and on', () => {
    const engine = engineWith(rule({ once: true }))
    expect(run(engine, [599, 600])).toEqual([1])
    engine.setRules([rule({ once: true, active: false })])
    engine.setRules([rule({ once: true })])
    expect(run(engine, [599, 600])).toEqual([1])
  })

  it('re-arms a repeating rule only after the price has gone clearly back', () => {
    // A basis point of 600 is 0.06: 599.95 is not far enough back, 599.9 is.
    expect(run(engineWith(rule()), [599, 600, 599.95, 600, 599.9, 600])).toEqual([1, 5])
    expect(
      run(engineWith(rule({ condition: 'below', level: 580 })), [581, 580, 580.03, 580, 580.1, 579])
    ).toEqual([1, 5])
  })

  it('does not fire again and again on a price bouncing at the level', () => {
    const bounce = [599.99, 600, 599.99, 600, 599.99, 600, 599.98, 600]
    expect(run(engineWith(rule()), bounce)).toEqual([1])
    // A low level, where a basis point is less than a cent: a cent's bounce still fires once.
    const low = [19.99, 20, 19.99, 20, 19.99, 20]
    expect(run(engineWith(rule({ level: 20 })), low)).toEqual([1])
    expect(run(engineWith(rule({ level: 20 })), [19.99, 20, 19.98, 20])).toEqual([1, 3])
  })

  it('watches the last trade or the middle of the bid and ask, as the rule says', () => {
    const engine = engineWith(rule({ id: 'last' }), rule({ id: 'mid', price: 'mid' }))
    engine.onQuote(quote(599, { bid: 598.9, ask: 599.1 }))
    // Last reaches the level while the middle does not.
    expect(engine.onQuote(quote(600, { bid: 599.4, ask: 599.6 })).map((f) => f.ruleId)).toEqual([
      'last'
    ])
    expect(engine.onQuote(quote(599.5, { bid: 599.9, ask: 600.1 }))).toMatchObject([
      { ruleId: 'mid', price: 600 }
    ])
  })

  it('counts a middle a rounding error short of the level as at it', () => {
    const engine = engineWith(rule({ level: 2.1, price: 'mid' }))
    engine.onQuote(quote(2.05, { bid: 2.04, ask: 2.06 }))
    // (2.09 + 2.11) / 2 is 2.0999999999999996 in floating point.
    expect(engine.onQuote(quote(2.1, { bid: 2.09, ask: 2.11 }))).toHaveLength(1)
  })

  it('ignores missing and unusable prices', () => {
    const engine = engineWith(rule({ id: 'last' }), rule({ id: 'mid', price: 'mid' }))
    expect(run(engine, [null, Number.NaN, Infinity, 0, -1])).toEqual([])
    // Nothing usable yet, so both rules are still armed for the first real price.
    expect(run(engine, [605])).toEqual([0])
    engine.onQuote(quote(599, { bid: 599, ask: 599.02 }))
    // No bid: no middle, so only the last trade counts.
    expect(engine.onQuote(quote(601, { bid: 0, ask: 601 })).map((f) => f.ruleId)).toEqual(['last'])
  })

  it('keeps the state of a rule through a new set of rules unless its level changed', () => {
    const engine = engineWith(rule())
    expect(run(engine, [601])).toEqual([0])
    engine.setRules([rule(), rule({ id: 'r2', symbol: 'QQQ' })])
    // Still waiting for the price to go back below the level.
    expect(run(engine, [602])).toEqual([])

    const moved = engineWith(rule())
    expect(run(moved, [601])).toEqual([0])
    moved.setRules([rule({ level: 602 })])
    // The new level starts over.
    expect(run(moved, [602])).toEqual([0])
  })

  it('leaves out inactive rules and other symbols', () => {
    const engine = engineWith(rule({ active: false }), rule({ id: 'q', symbol: 'QQQ' }))
    expect(run(engine, [599, 600])).toEqual([])
  })
})
