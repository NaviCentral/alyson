import type { Bar, SessionLine } from './chart'
import { acrossSessions } from './indicators'
import { addDays, easternParts, weekday } from './market'

// A trading session is one weekday's regular hours, 9:30 to 16:00 Eastern (docs/PLAN.md).
export const OPEN_MINUTE = 9 * 60 + 30
export const CLOSE_MINUTE = 16 * 60

// Market holidays are not known yet, so a request reaches back this many extra weekdays and the
// chart keeps the sessions actually present. Two holidays can fall in one week (Christmas and New
// Year's Day), and before the open today has no bars yet.
const SPARE_WEEKDAYS = 3

const isWeekday = (date: string): boolean => weekday(date) % 6 !== 0

export function weekdaysBack(date: string, count: number): string {
  let day = date
  for (let left = count; left > 0;) {
    day = addDays(day, -1)
    if (isWeekday(day)) left--
  }
  return day
}

// Milliseconds since the epoch at a wall-clock time in New York.
export function easternTime(date: string, minute: number): number {
  const wall = Date.parse(`${date}T00:00:00Z`) + minute * 60_000
  // Guess standard time, then correct by how far the clock there reads from the wanted time.
  const guess = wall + 5 * 3_600_000
  const shown = easternParts(guess)
  return guess - (Date.parse(`${shown.date}T00:00:00Z`) + shown.minute * 60_000 - wall)
}

// Where a candle request starts to cover the last `sessions` sessions as of `today`, an Eastern
// date. It depends on the date alone, so it stays the same from one render to the next.
export function sessionsStart(today: string, sessions: number): number {
  let latest = today
  while (!isWeekday(latest)) latest = addDays(latest, -1)
  return easternTime(weekdaysBack(latest, sessions - 1 + SPARE_WEEKDAYS), OPEN_MINUTE)
}

// Sessions of bars needed before the first one shown, for lines that look back `bars` bars.
export const lookbackSessions = (bars: number, barMinutes: number): number =>
  Math.ceil(bars / ((CLOSE_MINUTE - OPEN_MINUTE) / barMinutes))

export interface Session {
  // The Eastern date, YYYY-MM-DD.
  date: string
  bars: Bar[]
}

// Bars grouped into sessions, oldest first. Bars must be in time order. Pre-market and
// after-hours bars are left out, as the plan's trading session does.
export function sessionsOf(bars: readonly Bar[]): Session[] {
  const sessions: Session[] = []
  for (const bar of bars) {
    const { date, minute } = easternParts(bar.time * 1000)
    if (minute < OPEN_MINUTE || minute >= CLOSE_MINUTE) continue
    const last = sessions.at(-1)
    if (last?.date === date) last.bars.push(bar)
    else sessions.push({ date, bars: [bar] })
  }
  return sessions
}

// Whether the session on an Eastern date has closed by `now`. Early closes are not known yet, so
// on those days a session counts as open until 16:00.
export function sessionClosed(date: string, now: number): boolean {
  const today = easternParts(now)
  return date < today.date || (date === today.date && today.minute >= CLOSE_MINUTE)
}

// The overlay's shared axis: each bar's Eastern time of day on one fixed UTC day, so the chart
// lays sessions over each other and its UTC labels read as Eastern times.
export const OVERLAY_DAY = Date.UTC(2000, 0, 3) / 1000

export const overlayTime = (time: number): number =>
  OVERLAY_DAY + easternParts(time * 1000).minute * 60

export interface Point {
  time: number
  value: number
}

export interface AcrossLine {
  kind: SessionLine
  // On the overlay's axis.
  points: Point[]
}

export const overlaySessions = (sessions: readonly Session[]): Session[] =>
  sessions.map(({ date, bars }) => ({
    date,
    bars: bars.map((bar) => ({ ...bar, time: overlayTime(bar.time) }))
  }))

export function acrossLines(
  sessions: readonly Session[],
  lines: readonly SessionLine[]
): AcrossLine[] {
  const bars = sessions.flatMap((s) => s.bars)
  return lines.map((kind) => ({
    kind,
    points: acrossSessions(bars, kind).map((p) => ({
      time: OVERLAY_DAY + p.minute * 60,
      value: p.value
    }))
  }))
}
