import { describe, expect, it } from 'vitest'
import type { Bar } from './chart'
import { easternParts } from './market'
import {
  OVERLAY_DAY,
  acrossLines,
  easternTime,
  lookbackSessions,
  overlaySessions,
  overlayTime,
  sessionsOf,
  sessionsStart
} from './sessions'

const at = (iso: string): number => Date.parse(iso) / 1000

const bar = (iso: string, close: number): Bar => ({
  time: at(iso),
  open: close,
  high: close,
  low: close,
  close,
  volume: 1
})

describe('easternTime', () => {
  it.each([
    ['2026-03-06', '2026-03-06T14:30:00Z'],
    // Clocks went forward on Sunday 2026-03-08 and back on Sunday 2026-11-01.
    ['2026-03-09', '2026-03-09T13:30:00Z'],
    ['2026-10-30', '2026-10-30T13:30:00Z'],
    ['2026-11-02', '2026-11-02T14:30:00Z']
  ])('opens %s at %s', (date, iso) => {
    expect(easternTime(date, 570)).toBe(Date.parse(iso))
  })
})

describe('sessionsStart', () => {
  it.each([
    // Five sessions reach back seven weekdays: four more, then three spare for holidays.
    ['a Friday', '2026-12-11', 5, '2026-12-02T14:30:00Z'],
    ['a Saturday counts from Friday', '2026-12-12', 5, '2026-12-02T14:30:00Z'],
    ['a Sunday counts from Friday', '2026-12-13', 5, '2026-12-02T14:30:00Z'],
    ['a Monday morning reaches over the weekend', '2026-12-14', 1, '2026-12-09T14:30:00Z'],
    ['across the change to summer time', '2026-03-10', 5, '2026-02-27T14:30:00Z'],
    ['in summer time', '2026-03-16', 1, '2026-03-11T13:30:00Z']
  ])('%s', (_, today, sessions, iso) => {
    expect(sessionsStart(today, sessions)).toBe(Date.parse(iso))
  })

  it('stays the same all through an Eastern day, whatever the UTC date', () => {
    const starts = [
      '2026-12-11T05:00:00Z',
      '2026-12-11T14:30:00Z',
      '2026-12-11T21:00:00Z',
      '2026-12-12T04:59:00Z'
    ].map((iso) => sessionsStart(easternParts(Date.parse(iso)).date, 5))
    expect(new Set(starts).size).toBe(1)
  })
})

describe('lookbackSessions', () => {
  it.each([
    [0, 5, 0],
    [50, 5, 1],
    [78, 5, 1],
    [79, 5, 2],
    [390, 1, 1],
    [391, 1, 2]
  ])('%i bars of %i minutes take %i sessions', (bars, minutes, sessions) => {
    expect(lookbackSessions(bars, minutes)).toBe(sessions)
  })
})

describe('sessionsOf', () => {
  const bars = [
    bar('2026-12-23T14:30:00Z', 1),
    bar('2026-12-23T20:55:00Z', 2),
    // 16:00 Eastern: after hours.
    bar('2026-12-23T21:00:00Z', 3),
    // Christmas Day has no bars. 9:00 Eastern: pre-market.
    bar('2026-12-26T14:00:00Z', 4),
    bar('2026-12-28T14:30:00Z', 5),
    bar('2026-12-28T15:00:00Z', 6)
  ]

  it('groups regular-hours bars by Eastern date and skips the dates with none', () => {
    expect(sessionsOf(bars).map((s) => [s.date, s.bars.map((b) => b.close)])).toEqual([
      ['2026-12-23', [1, 2]],
      ['2026-12-28', [5, 6]]
    ])
  })

  it('keeps the last sessions present when a holiday falls among them', () => {
    const more = [...bars, bar('2026-12-29T14:30:00Z', 7)]
    expect(
      sessionsOf(more)
        .slice(-2)
        .map((s) => s.date)
    ).toEqual(['2026-12-28', '2026-12-29'])
  })

  it('puts a late session in its Eastern date, not the next UTC date', () => {
    expect(sessionsOf([bar('2026-12-12T00:55:00Z', 1)])).toEqual([])
    expect(sessionsOf([bar('2026-12-11T20:55:00Z', 1)])[0].date).toBe('2026-12-11')
  })
})

describe('the overlay axis', () => {
  it('puts the same Eastern time on one point in winter and summer', () => {
    const winter = overlayTime(at('2026-03-06T14:35:00Z'))
    const summer = overlayTime(at('2026-03-09T13:35:00Z'))
    expect(winter).toBe(summer)
    expect(winter).toBe(OVERLAY_DAY + (9 * 60 + 35) * 60)
    // The chart labels its axis in UTC, which then reads as Eastern.
    expect(new Date(winter * 1000).toISOString().slice(11, 16)).toBe('09:35')
  })

  it('moves every session onto the axis and keeps its date and prices', () => {
    const sessions = sessionsOf([
      bar('2026-03-06T14:30:00Z', 100),
      bar('2026-03-09T13:30:00Z', 104)
    ])
    expect(overlaySessions(sessions)).toEqual([
      {
        date: '2026-03-06',
        bars: [{ ...bar('2026-03-06T14:30:00Z', 100), time: OVERLAY_DAY + 570 * 60 }]
      },
      {
        date: '2026-03-09',
        bars: [{ ...bar('2026-03-09T13:30:00Z', 104), time: OVERLAY_DAY + 570 * 60 }]
      }
    ])
  })
})

describe('acrossLines', () => {
  const sessions = sessionsOf([
    bar('2026-03-06T14:30:00Z', 100),
    bar('2026-03-06T14:35:00Z', 101),
    bar('2026-03-09T13:30:00Z', 104),
    bar('2026-03-09T13:35:00Z', 103),
    bar('2026-03-10T13:30:00Z', 110)
  ])

  it('takes the median and mean at each time of day, on the overlay axis', () => {
    const [median, mean] = acrossLines(sessions, ['median', 'mean'])
    expect(median).toEqual({
      kind: 'median',
      points: [
        { time: OVERLAY_DAY + 570 * 60, value: 104 },
        { time: OVERLAY_DAY + 575 * 60, value: 102 }
      ]
    })
    expect(mean.points.map((p) => p.value)).toEqual([314 / 3, 102])
  })

  it('draws nothing when no line is asked for', () => {
    expect(acrossLines(sessions, [])).toEqual([])
  })
})
