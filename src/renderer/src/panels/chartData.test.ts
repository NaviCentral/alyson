import { describe, expect, it } from 'vitest'
import { DEFAULT_CHART, type Bar } from '../../../shared/chart'
import { OVERLAY_DAY } from '../../../shared/sessions'
import { changedPoints, intradayData } from './chartData'

const point = (time: number, value: number): { time: number; value: number } => ({ time, value })

describe('changedPoints', () => {
  const before = [point(1, 10), point(2, 11), point(3, 12)]

  it.each([
    ['nothing when nothing changed', [point(1, 10), point(2, 11), point(3, 12)], []],
    ['the last bar moving', [point(1, 10), point(2, 11), point(3, 13)], [2]],
    ['a new bar', [...before, point(4, 9)], [3]],
    [
      'the last bar closing as the next opens',
      [point(1, 10), point(2, 11), point(3, 14), point(4, 9)],
      [2, 3]
    ],
    // A line across sessions changes in the middle as the latest session's bar moves.
    ['a point in the middle', [point(1, 10), point(2, 15), point(3, 12)], [1]]
  ])('finds %s', (_, after, changed) => {
    expect(changedPoints(before, after)).toEqual(changed)
  })

  const level = (value: number): { time: number; value: number }[] =>
    Array.from({ length: 12 }, (_, i) => point(i + 1, value))

  it.each([
    ['a point is removed', before, before.slice(1)],
    ['a time moves', before, [point(1, 10), point(5, 11), point(3, 12)]],
    ['a new history arrives', before, Array.from({ length: 20 }, (_, i) => point(i + 1, i))],
    ['a level line moves everywhere', level(6), level(7)]
  ])('asks for the whole series when %s', (_, from, to) => {
    expect(changedPoints(from, to)).toBeNull()
  })
})

describe('intradayData', () => {
  const bar = (iso: string, close: number): Bar => ({
    time: Date.parse(iso) / 1000,
    open: close,
    high: close,
    low: close,
    close,
    volume: 10
  })
  const bars = [
    bar('2026-12-08T20:55:00Z', 99),
    bar('2026-12-09T14:30:00Z', 100),
    bar('2026-12-09T20:55:00Z', 101),
    bar('2026-12-10T14:30:00Z', 102),
    bar('2026-12-10T14:35:00Z', 103)
  ]
  const spec = { ...DEFAULT_CHART, range: '5D' as const, interval: 'minute' as const }
  const overlay = { ...spec, grouping: 'session' as const }
  // 5 p.m. Eastern on 2026-12-10, after both sessions closed.
  const closed = Date.parse('2026-12-10T22:00:00Z')

  it('shows the last sessions and compares with the session before them', () => {
    const data = intradayData(bars, true, 2, { ...spec, derived: [] }, 'SPY', closed)
    expect(data.kind === 'intraday' && data.bars.map((b) => b.close)).toEqual([100, 101, 102, 103])
    expect(data.kind === 'intraday' && data.previousClose).toBe(99)
    expect(data.base).toBe(101)
    expect(data.last).toBe(103)
  })

  it('overlays the sessions on one axis with the median across them', () => {
    const data = intradayData(bars, true, 2, overlay, 'SPY', closed)
    if (data.kind !== 'overlay') throw new Error('not an overlay')
    expect(data.sessions.map((s) => s.date)).toEqual(['2026-12-09', '2026-12-10'])
    expect(data.lines).toEqual([
      {
        kind: 'median',
        points: [
          { time: OVERLAY_DAY + 570 * 60, value: 101 },
          { time: OVERLAY_DAY + 575 * 60, value: 103 },
          { time: OVERLAY_DAY + 955 * 60, value: 101 }
        ]
      }
    ])
  })

  it('leaves a session still trading out of the lines across sessions', () => {
    const trading = Date.parse('2026-12-10T15:00:00Z')
    const data = intradayData(bars, true, 2, overlay, 'SPY', trading)
    if (data.kind !== 'overlay') throw new Error('not an overlay')
    expect(data.sessions.map((s) => s.date)).toEqual(['2026-12-09', '2026-12-10'])
    expect(data.lines[0].points).toEqual([
      { time: OVERLAY_DAY + 570 * 60, value: 100 },
      { time: OVERLAY_DAY + 955 * 60, value: 101 }
    ])
  })

  it('keeps the zoom when a bar arrives', () => {
    const first = intradayData(bars, true, 2, spec, 'SPY', closed)
    const more = [...bars, bar('2026-12-10T14:40:00Z', 104)]
    const next = intradayData(more, true, 2, spec, 'SPY', closed)
    expect(next.fitKey).toBe(first.fitKey)
  })
})
