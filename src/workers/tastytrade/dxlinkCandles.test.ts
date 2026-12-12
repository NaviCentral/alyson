import { describe, expect, it } from 'vitest'
import {
  CandleSeries,
  REMOVE_EVENT,
  SNAPSHOT_BEGIN,
  SNAPSHOT_END,
  SNAPSHOT_SNIP,
  toCandleEvent,
  TX_PENDING,
  type CandleEvent
} from './dxlinkCandles'

// 2026-12-10 09:30 ET, and five-minute steps from it.
const OPEN = Date.parse('2026-12-10T14:30:00Z')
const at = (minutes: number): number => OPEN + minutes * 60_000

function candle(minutes: number, flags = 0, close = 100 + minutes): CandleEvent {
  const time = at(minutes)
  return {
    time,
    flags,
    bar: { time: time / 1000, open: 100, high: close + 1, low: 99, close, volume: 10 }
  }
}

// The placeholder dxFeed sends at the subscription's start when no candle begins there.
const placeholder = (minutes: number, flags = SNAPSHOT_END): CandleEvent => ({
  time: at(minutes),
  flags: flags | REMOVE_EVENT,
  bar: null
})

const times = (series: CandleSeries): number[] =>
  series.all().map((bar) => (bar.time * 1000 - OPEN) / 60_000)

function loaded(): CandleSeries {
  const series = new CandleSeries()
  series.apply(candle(10, SNAPSHOT_BEGIN))
  series.apply(candle(5))
  series.apply(candle(0))
  series.apply(placeholder(-5))
  return series
}

describe('Candle series', () => {
  it('builds bars oldest first from a newest-first snapshot, without the start placeholder', () => {
    const series = new CandleSeries()
    expect(series.apply(candle(10, SNAPSHOT_BEGIN))).toBeNull()
    expect(series.apply(candle(5))).toBeNull()
    expect(series.apply(candle(0))).toBeNull()
    expect(series.complete).toBe(false)
    expect(series.apply(placeholder(-5))).toEqual({ replace: true, snapshot: true })
    expect(times(series)).toEqual([0, 5, 10])
    expect(series.complete).toBe(true)
  })

  it('updates the forming bar in place and appends new ones', () => {
    const series = loaded()
    const change = series.apply(candle(10, 0, 120))
    expect(change).toEqual({ replace: false, bars: [candle(10, 0, 120).bar] })
    series.apply(candle(15))
    expect(times(series)).toEqual([0, 5, 10, 15])
    expect(series.all()[2].close).toBe(120)
  })

  it('applies a transaction only when its last event arrives', () => {
    const series = loaded()
    expect(series.apply(candle(15, TX_PENDING))).toBeNull()
    expect(series.apply(candle(20, TX_PENDING))).toBeNull()
    expect(times(series)).toEqual([0, 5, 10])
    const change = series.apply(candle(25))
    expect(change?.replace === false && change.bars.map((b) => b.close)).toEqual([115, 120, 125])
    expect(times(series)).toEqual([0, 5, 10, 15, 20, 25])
  })

  it('removes a bar the stream withdraws and asks for the whole series to be sent again', () => {
    const series = loaded()
    expect(series.apply({ time: at(5), flags: REMOVE_EVENT, bar: null })).toEqual({
      replace: true,
      snapshot: false
    })
    expect(times(series)).toEqual([0, 10])
  })

  it('replaces everything with a new snapshot, so no stale bar survives it', () => {
    const series = loaded()
    series.apply(candle(15, SNAPSHOT_BEGIN))
    expect(times(series)).toEqual([0, 5, 10])
    series.apply(candle(10))
    expect(series.apply(candle(5, SNAPSHOT_END))).toEqual({ replace: true, snapshot: true })
    expect(times(series)).toEqual([5, 10, 15])
  })

  it('accepts a snapshot snipped by a limit as finished', () => {
    const series = new CandleSeries()
    series.apply(candle(10, SNAPSHOT_BEGIN))
    expect(series.apply(candle(5, SNAPSHOT_SNIP))).toEqual({ replace: true, snapshot: true })
    expect(times(series)).toEqual([5, 10])
    expect(series.complete).toBe(true)
  })

  it('takes an empty snapshot as finished with no bars', () => {
    const series = loaded()
    expect(series.apply(placeholder(0, SNAPSHOT_BEGIN | SNAPSHOT_END))).toEqual({
      replace: true,
      snapshot: true
    })
    expect(series.all()).toEqual([])
  })

  it('holds a finished snapshot back while a transaction is still pending', () => {
    const series = new CandleSeries()
    series.apply(candle(10, SNAPSHOT_BEGIN))
    expect(series.apply(candle(5, SNAPSHOT_END | TX_PENDING))).toBeNull()
    expect(series.all()).toEqual([])
    expect(series.apply(candle(10, 0, 130))).toEqual({ replace: true, snapshot: true })
    expect(series.all().map((b) => b.close)).toEqual([105, 130])
  })

  it('drops a snapshot cut off by a reconnect and keeps the bars it had', () => {
    const series = loaded()
    series.apply(candle(20, SNAPSHOT_BEGIN))
    series.reset()
    series.apply(candle(15))
    expect(times(series)).toEqual([0, 5, 10, 15])
  })

  it('returns the bars from a start time', () => {
    const series = loaded()
    expect(series.since(at(5)).map((b) => b.close)).toEqual([105, 110])
    expect(series.since(at(-60))).toBe(series.all())
    expect(series.since(at(60))).toEqual([])
  })

  it('reads a COMPACT candle row, with seconds for the bar and no bar when prices are NaN', () => {
    const row = {
      eventType: 'Candle',
      eventSymbol: 'SPY{=5m,tho=true}',
      eventFlags: SNAPSHOT_BEGIN,
      time: at(5),
      open: 1,
      high: 2,
      low: 0.5,
      close: 1.5,
      volume: 'NaN'
    }
    expect(toCandleEvent(row)).toEqual({
      time: at(5),
      flags: SNAPSHOT_BEGIN,
      bar: { time: at(5) / 1000, open: 1, high: 2, low: 0.5, close: 1.5, volume: 0 }
    })
    expect(toCandleEvent({ ...row, open: 'NaN' })?.bar).toBeNull()
  })
})
