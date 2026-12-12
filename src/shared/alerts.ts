import type { Quote } from './broker'

// Price alerts, evaluated by fixed code in the broker process against every quote as it
// arrives. Claude is never in this path.

export interface AlertRule {
  id: string
  symbol: string
  // 'above' fires when the price is at or above `level`, at once if it already is when the rule
  // is set; 'below' the reverse. Every trade counts, in any session: pre-market, after hours
  // and overnight (docs/PLAN.md, Decisions).
  condition: 'above' | 'below'
  level: number
  // Which price is watched: the last trade, or the middle of the bid and ask.
  price: 'last' | 'mid'
  // A one-time alert switches itself off when it fires; otherwise it fires again after the
  // price has gone back across the level.
  once: boolean
  active: boolean
  // Milliseconds since the epoch.
  createdAt: number
  note?: string
}

// What a new rule needs; the id, creation time and active flag are filled in when it is saved.
export type NewAlertRule = Pick<AlertRule, 'symbol' | 'condition' | 'level' | 'price' | 'once'> &
  Pick<Partial<AlertRule>, 'note'>

export type AlertRuleChanges = Partial<
  Pick<AlertRule, 'condition' | 'level' | 'price' | 'once' | 'active' | 'note'>
>

export interface AlertFiring {
  ruleId: string
  symbol: string
  condition: AlertRule['condition']
  level: number
  // The price that reached the level.
  price: number
  // Milliseconds since the epoch.
  at: number
}

// A firing as kept in the alert log, which outlives the rule.
export interface AlertLogEntry extends AlertFiring {
  id: number
}

export interface AlertsApi {
  rules(): Promise<AlertRule[]>
  // Newest first.
  log(limit: number): Promise<AlertLogEntry[]>
  // null once saved, otherwise why not.
  add(rule: NewAlertRule): Promise<string | null>
  update(id: string, changes: AlertRuleChanges): Promise<void>
  remove(id: string): Promise<void>
  // Every rule, after any change.
  onRules(listener: (rules: AlertRule[]) => void): () => void
  onFired(listener: (entry: AlertLogEntry) => void): () => void
}

const usable = (n: number | null): number | null =>
  n !== null && Number.isFinite(n) && n > 0 ? n : null

// The price a rule watches, or null when the quote has none to compare. A zero bid or ask means
// there is no bid or offer, so it gives no middle.
export function watchedPrice(quote: Quote, kind: AlertRule['price']): number | null {
  if (kind === 'last') return usable(quote.last)
  const bid = usable(quote.bid)
  const ask = usable(quote.ask)
  return bid !== null && ask !== null ? (bid + ask) / 2 : null
}

const LEVEL = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 4
})

export const formatLevel = (n: number): string => LEVEL.format(n)

// "SPY above 600.00": a notification's title and how rules are named everywhere.
export const describeRule = (rule: Pick<AlertRule, 'symbol' | 'condition' | 'level'>): string =>
  `${rule.symbol} ${rule.condition} ${formatLevel(rule.level)}`

const EASTERN_TIME = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23'
})

// HH:MM:SS. US market times are Eastern, whatever the computer's own time zone.
export const easternTime = (ms: number): string => EASTERN_TIME.format(ms)
