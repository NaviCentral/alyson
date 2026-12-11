const decimals = (digits: number): Intl.NumberFormat =>
  new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })

const TWO = decimals(2)
const FOUR = decimals(4)

export const formatPrice = (n: number): string => (Math.abs(n) < 1 ? FOUR : TWO).format(n)

export const formatSigned = (n: number): string => (n < 0 ? '−' : '+') + TWO.format(Math.abs(n))

export function formatVolume(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)} B`
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)} K`
  return String(Math.round(n))
}

// Daily bar times are the session date at 00:00 UTC.
export const formatSession = (time: number): string =>
  new Date(time * 1000).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  })

export const percentChange = (now: number, before: number): number => (now / before - 1) * 100
