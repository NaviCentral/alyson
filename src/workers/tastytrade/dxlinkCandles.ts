import type { Bar } from '../../shared/chart'
import { num, type FeedEvent } from './dxlink'

// dxFeed's eventFlags bits for indexed events such as Candle, from the IndexedEvent and
// TimeSeriesEvent javadoc (docs.dxfeed.com/dxfeed/api/com/dxfeed/event/IndexedEvent.html):
// - a snapshot arrives newest first, from SNAPSHOT_BEGIN to SNAPSHOT_END, or SNAPSHOT_SNIP when
//   a limit cut it short, and replaces everything held;
// - its last event may be a placeholder at the subscription's start time marked REMOVE_EVENT,
//   and an empty snapshot is a single event with BEGIN, END and REMOVE_EVENT;
// - TX_PENDING holds events back until one arrives without it, so they apply together.
export const TX_PENDING = 0x01
export const REMOVE_EVENT = 0x02
export const SNAPSHOT_BEGIN = 0x04
export const SNAPSHOT_END = 0x08
export const SNAPSHOT_SNIP = 0x10

export interface CandleEvent {
  // Milliseconds since the epoch: the start of the candle's period.
  time: number
  flags: number
  // null when the event removes the candle or carries no prices.
  bar: Bar | null
}

export function toCandleEvent(event: FeedEvent): CandleEvent | null {
  const time = num(event.time)
  if (time === null) return null
  const open = num(event.open)
  const high = num(event.high)
  const low = num(event.low)
  const close = num(event.close)
  const bar =
    open === null || high === null || low === null || close === null
      ? null
      : { time: Math.floor(time / 1000), open, high, low, close, volume: num(event.volume) ?? 0 }
  return { time, flags: num(event.eventFlags) ?? 0, bar }
}

// What a committed event or transaction changed. `replace` means everything held has to be sent
// again, because bars were removed or a snapshot replaced them; `snapshot` that one finished.
export type SeriesChange = { replace: true; snapshot: boolean } | { replace: false; bars: Bar[] }

// One candle symbol's bars, kept in step with the stream's snapshots and transactions.
export class CandleSeries {
  // True once a snapshot has finished since the last reset.
  complete = false
  private readonly bars = new Map<number, Bar>()
  private sorted: Bar[] | null = []
  // Changes held back by a snapshot or transaction in progress, by bar time in seconds.
  private readonly pending = new Map<number, Bar | null>()
  private inSnapshot = false
  // The pending changes start with a snapshot and replace everything when they apply.
  private replacing = false

  apply(event: CandleEvent): SeriesChange | null {
    const { flags } = event
    if (flags & SNAPSHOT_BEGIN) {
      this.pending.clear()
      this.inSnapshot = true
      this.replacing = true
    }
    this.pending.set(Math.floor(event.time / 1000), flags & REMOVE_EVENT ? null : event.bar)
    if (this.inSnapshot && flags & (SNAPSHOT_END | SNAPSHOT_SNIP)) this.inSnapshot = false
    if (this.inSnapshot || flags & TX_PENDING) return null
    return this.commit()
  }

  // A new connection: whatever was half received will be sent again in a new snapshot.
  reset(): void {
    this.pending.clear()
    this.inSnapshot = false
    this.replacing = false
  }

  // Oldest first.
  all(): Bar[] {
    this.sorted ??= [...this.bars.values()].sort((a, b) => a.time - b.time)
    return this.sorted
  }

  // Oldest first, from `ms` (milliseconds since the epoch) on.
  since(ms: number): Bar[] {
    const bars = this.all()
    const start = bars.findIndex((bar) => bar.time * 1000 >= ms)
    if (start === -1) return []
    return start === 0 ? bars : bars.slice(start)
  }

  private commit(): SeriesChange | null {
    let change: SeriesChange | null
    if (this.replacing) {
      this.bars.clear()
      for (const [time, bar] of this.pending) if (bar) this.bars.set(time, bar)
      this.complete = true
      change = { replace: true, snapshot: true }
    } else {
      const bars: Bar[] = []
      let removed = false
      for (const [time, bar] of this.pending) {
        if (bar) {
          this.bars.set(time, bar)
          bars.push(bar)
        } else if (this.bars.delete(time)) {
          removed = true
        }
      }
      change = removed
        ? { replace: true, snapshot: false }
        : bars.length
          ? { replace: false, bars: bars.sort((a, b) => a.time - b.time) }
          : null
    }
    this.pending.clear()
    this.replacing = false
    if (change) this.sorted = null
    return change
  }
}
