import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { addDays, timeToDate, type DailyBarsUpdate } from '../shared/market'
import {
  DailyBarsService,
  latestSession,
  planFetch,
  readBars,
  saveFetch,
  sessionDate
} from './bars'
import { Massive, type MassiveBar } from './massive'
import { migrate } from './migrations'

const at = Date.parse

function database(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  migrate(db)
  return db
}

// Weekday bars ending on `last`, stamped at midnight Eastern as Massive did before 2026-12-07.
function massiveBars(last: string, count: number): MassiveBar[] {
  const bars: MassiveBar[] = []
  for (let day = last; bars.length < count; day = addDays(day, -1)) {
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
    if (weekday === 0 || weekday === 6) continue
    const close = 100 + bars.length
    bars.unshift({ t: at(`${day}T00:00:00-05:00`), o: close, h: close, l: close, c: close, v: 1 })
  }
  return bars
}

describe('latestSession', () => {
  it.each([
    ['Friday before the bars are published', '2026-12-11T20:00:00-05:00', '2026-12-10'],
    ['Friday after', '2026-12-11T20:31:00-05:00', '2026-12-11'],
    ['Friday late, already Saturday in UTC', '2026-12-11T23:00:00-05:00', '2026-12-11'],
    ['Monday morning', '2026-12-14T09:00:00-05:00', '2026-12-11'],
    ['a summer evening', '2026-07-06T20:45:00-04:00', '2026-07-06']
  ])('%s', (_, now, session) => {
    expect(latestSession(at(now))).toBe(session)
  })
})

describe('planFetch', () => {
  const friday = at('2026-12-11T21:00:00-05:00')

  it('takes all the history the plan allows the first time', () => {
    expect(planFetch(null, null, friday)).toEqual({ from: '2024-12-18', to: '2026-12-11' })
  })

  it('fetches only the sessions after the cached ones once a new one is published', () => {
    expect(planFetch(at('2026-12-10T21:00:00-05:00'), '2026-12-10', friday)).toEqual({
      from: '2026-12-11',
      to: '2026-12-11'
    })
  })

  it('does not fetch again until the next session is published', () => {
    expect(planFetch(friday, '2026-12-11', at('2026-12-14T19:00:00-05:00'))).toBeNull()
  })
})

describe('daily bar cache', () => {
  it('dates bars stamped either side of Massive’s 2026-12-07 change', () => {
    expect(sessionDate(at('2026-12-04T00:00:00-05:00'))).toBe('2026-12-04')
    expect(sessionDate(at('2026-12-07T21:00:00-05:00'))).toBe('2026-12-08')
  })

  it('returns the range plus the lookback bars before it', () => {
    const db = database()
    saveFetch(db, 'SPY', massiveBars('2026-12-11', 40), 0)
    const { bars, start } = readBars(db, 'SPY', '1M', 5)
    expect(start).toBe(5)
    expect(timeToDate(bars[start].time)).toBe('2026-11-11')
    expect(timeToDate(bars.at(-1)!.time)).toBe('2026-12-11')
  })

  it('fetches a symbol once per session and answers from the cache meanwhile', async () => {
    const db = database()
    const requested: string[] = []
    const massive = new Massive(undefined, {
      now: () => 0,
      sleep: async () => {},
      fetch: async (url) => {
        requested.push(String(url))
        return Response.json({ results: massiveBars('2026-12-11', 30) })
      }
    })
    const updates: DailyBarsUpdate[] = []
    const service = new DailyBarsService(
      () => db,
      massive,
      (u) => updates.push(u),
      () => at('2026-12-11T21:00:00-05:00')
    )

    expect(service.get('SPY', '1M').status).toEqual({ state: 'no-key' })
    service.setKey('test-key')
    await expect.poll(() => updates.at(-1)?.status).toEqual({ state: 'fresh' })

    const result = service.get('SPY', '1M')
    expect(result.status).toEqual({ state: 'fresh' })
    expect(result.bars.length).toBeGreaterThan(15)
    expect(requested).toHaveLength(1)
    expect(requested[0]).toContain('/range/1/day/2024-12-18/2026-12-11')
  })
})
