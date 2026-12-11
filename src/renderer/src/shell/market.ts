import { useEffect, useState } from 'react'

const EASTERN = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23'
})

export interface MarketClock {
  open: boolean
  // Eastern time, HH:MM:SS.
  time: string
}

// NYSE regular hours, 09:30 to 16:00 Eastern on weekdays. Holidays and early closes are not
// known yet, so on those days this says open when the exchange is shut.
export function marketClock(now: Date): MarketClock {
  const parts = Object.fromEntries(EASTERN.formatToParts(now).map((p) => [p.type, p.value]))
  const minutes = Number(parts.hour) * 60 + Number(parts.minute)
  const weekday = parts.weekday !== 'Sat' && parts.weekday !== 'Sun'
  return {
    open: weekday && minutes >= 9 * 60 + 30 && minutes < 16 * 60,
    time: `${parts.hour}:${parts.minute}:${parts.second}`
  }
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
