import { useEffect, useState } from 'react'
import { tradingSession, type TradingSession } from '../../../shared/quotes'

const EASTERN = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23'
})

export interface MarketClock {
  // The US equity session trading now; null when none is.
  session: TradingSession | null
  // Eastern time, HH:MM:SS.
  time: string
}

// Holidays and early closes are not known yet, so on those days this names a session when the
// exchange is shut.
export function marketClock(now: Date): MarketClock {
  const parts = Object.fromEntries(EASTERN.formatToParts(now).map((p) => [p.type, p.value]))
  return {
    session: tradingSession(now.getTime()),
    time: `${parts.hour}:${parts.minute}:${parts.second}`
  }
}

// The time, moved on every half minute: enough for anything that changes at the open or close,
// without redrawing every second.
export function useSessionNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

// Ticks on the second boundary so the clock never shows a second late.
export function useMarketClock(): MarketClock {
  const [clock, setClock] = useState(() => marketClock(new Date()))
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const tick = (): void => {
      setClock(marketClock(new Date()))
      timer = setTimeout(tick, 1000 - (Date.now() % 1000))
    }
    timer = setTimeout(tick, 1000 - (Date.now() % 1000))
    return () => clearTimeout(timer)
  }, [])
  return clock
}
