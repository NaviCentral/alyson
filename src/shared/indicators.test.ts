import { describe, expect, it } from 'vitest'
import type { Bar } from './chart'
import { acrossSessions, band, ema, sma } from './indicators'

const bar = (iso: string, close: number): Bar => ({
  time: Date.parse(iso) / 1000,
  open: close,
  high: close,
  low: close,
  close,
  volume: 1
})

describe('moving averages', () => {
  it('averages the last n values and leaves the warm-up empty', () => {
    expect(sma([1, 2, 3, 4, 5], 3)).toEqual([null, null, 2, 3, 4])
  })

  it('seeds the exponential average with the simple one, then weights recent values', () => {
    const result = ema([1, 2, 3, 4, 5], 3)
    expect(result.slice(0, 3)).toEqual([null, null, 2])
    expect(result[3]).toBeCloseTo(3)
    expect(ema([10, 10, 10, 20], 3)[3]).toBeCloseTo(15)
  })

  it('puts the band k population standard deviations either side of the mean', () => {
    const { upper, middle, lower } = band([2, 4, 4, 4, 5, 5, 7, 9], 8, 2)
    expect(middle[7]).toBe(5)
    expect(upper[7]).toBe(9)
    expect(lower[7]).toBe(1)
    expect(upper[6]).toBeNull()
  })
})

describe('acrossSessions', () => {
  // 9:30 Eastern is 14:30 UTC in winter and 13:30 UTC in summer.
  const bars = [
    bar('2026-03-06T14:30:00Z', 100),
    bar('2026-03-06T14:31:00Z', 101),
    bar('2026-03-09T13:30:00Z', 104),
    bar('2026-03-09T13:31:00Z', 103),
    bar('2026-03-10T13:30:00Z', 110)
  ]

  it('lines sessions up by Eastern time of day across a daylight-saving change', () => {
    expect(acrossSessions(bars, 'median')).toEqual([
      { minute: 570, value: 104, sessions: 3 },
      { minute: 571, value: 102, sessions: 2 }
    ])
  })

  it('takes the mean when asked', () => {
    expect(acrossSessions(bars, 'mean')[0].value).toBeCloseTo(314 / 3)
  })
})
