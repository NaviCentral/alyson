import { describe, expect, it } from 'vitest'
import { BASIC_RATE, Massive } from './massive'

const KEY = 'test-key-123'

// A clock that jumps forward when the client sleeps, and a server that answers from a list.
function setup(...responses: (() => Response)[]): {
  massive: Massive
  calls: { url: string; at: number; auth: string }[]
} {
  let now = 0
  const calls: { url: string; at: number; auth: string }[] = []
  const massive = new Massive(BASIC_RATE, {
    now: () => now,
    sleep: async (ms) => {
      now += ms
    },
    fetch: async (url, init) => {
      const auth = (init?.headers as Record<string, string>).Authorization
      calls.push({ url: String(url), at: now, auth })
      return (responses.shift() ?? (() => Response.json({ results: [] })))()
    }
  })
  massive.setKey(KEY)
  return { massive, calls }
}

describe('Massive client', () => {
  it('holds requests back to five a minute instead of failing them', async () => {
    const { massive, calls } = setup()
    await Promise.all(
      ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((s) =>
        massive.dailyBars(s, '2026-01-01', '2026-01-31')
      )
    )
    expect(calls.map((c) => c.at)).toEqual([0, 0, 0, 0, 0, 60_000, 60_000])
  })

  it('waits out a 429 and tries again', async () => {
    const { massive, calls } = setup(
      () => Response.json({ status: 'ERROR' }, { status: 429 }),
      () => Response.json({ results: [{ t: 1, o: 1, h: 1, l: 1, c: 1, v: 1 }] })
    )
    await expect(massive.dailyBars('SPY', '2026-01-01', '2026-01-31')).resolves.toHaveLength(1)
    expect(calls.map((c) => c.at)).toEqual([0, 60_000])
  })

  it('passes on Massive’s own message and keeps the key out of URLs and errors', async () => {
    const { massive, calls } = setup(() =>
      Response.json(
        { status: 'NOT_AUTHORIZED', message: `Your plan doesn't include this data timeframe` },
        { status: 403 }
      )
    )
    const error = await massive.dailyBars('SPY', '2020-01-01', '2026-01-31').catch((e) => e)
    expect(error.message).toBe(`Massive says: Your plan doesn't include this data timeframe`)
    expect(calls[0].url).not.toContain(KEY)
    expect(calls[0].auth).toBe(`Bearer ${KEY}`)
  })

  it('refuses to queue anything without a key', async () => {
    const { massive } = setup()
    massive.setKey(null)
    await expect(massive.dailyBars('SPY', '2026-01-01', '2026-01-31')).rejects.toThrow(
      'No Massive key'
    )
  })
})
