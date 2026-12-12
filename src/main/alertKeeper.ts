import {
  describeRule,
  easternTime,
  formatLevel,
  type AlertFiring,
  type AlertLogEntry,
  type AlertRule,
  type AlertRuleChanges,
  type NewAlertRule
} from '../shared/alerts'

// The main process's side of alerts, without Electron so it can be tested: it keeps the rules,
// hands the active ones to the engine and the stream, and handles each firing.

// The same symbols the command bar accepts.
const SYMBOL = /^[A-Z][A-Z0-9.-]{0,9}$/
const MAX_LEVEL = 10_000_000
const MAX_NOTE = 200

const isLevel = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 && v < MAX_LEVEL
const isCondition = (v: unknown): v is AlertRule['condition'] => v === 'above' || v === 'below'
const isPrice = (v: unknown): v is AlertRule['price'] => v === 'last' || v === 'mid'
const isNote = (v: unknown): v is string => typeof v === 'string' && v.length <= MAX_NOTE

// A new rule as a window sent it, checked; null if anything in it is wrong.
export function checkNewRule(input: unknown): NewAlertRule | null {
  if (typeof input !== 'object' || input === null) return null
  const { symbol, condition, level, price, once, note } = input as Record<string, unknown>
  const ticker = typeof symbol === 'string' ? symbol.trim().toUpperCase() : ''
  if (!SYMBOL.test(ticker) || !isCondition(condition) || !isLevel(level)) return null
  if (!isPrice(price) || typeof once !== 'boolean') return null
  if (note !== undefined && !isNote(note)) return null
  return { symbol: ticker, condition, level, price, once, ...(note && { note }) }
}

const CHECKS: { [K in keyof Required<AlertRuleChanges>]: (v: unknown) => boolean } = {
  condition: isCondition,
  level: isLevel,
  price: isPrice,
  once: (v) => typeof v === 'boolean',
  active: (v) => typeof v === 'boolean',
  note: isNote
}

// Changes to a rule as a window sent them; null if any of them is wrong or there are none.
export function checkChanges(input: unknown): AlertRuleChanges | null {
  if (typeof input !== 'object' || input === null) return null
  const changes: Record<string, unknown> = {}
  for (const [key, check] of Object.entries(CHECKS)) {
    const value = (input as Record<string, unknown>)[key]
    if (value === undefined) continue
    if (!check(value)) return null
    changes[key] = value
  }
  return Object.keys(changes).length ? (changes as AlertRuleChanges) : null
}

// The services worker's alert methods.
export interface AlertStore {
  rules(): Promise<AlertRule[]>
  add(rule: NewAlertRule): Promise<AlertRule[]>
  update(id: string, changes: AlertRuleChanges): Promise<AlertRule[]>
  remove(id: string): Promise<AlertRule[]>
  log(firing: AlertFiring): Promise<AlertLogEntry>
}

export interface AlertOutputs {
  // The active rules, for the broker process's engine and the quote stream.
  watch(active: AlertRule[]): void
  // Every rule, for the windows.
  rules(rules: AlertRule[]): void
  notify(title: string, body: string): void
  // A firing as logged, for the windows.
  fired(entry: AlertLogEntry): void
}

export class AlertKeeper {
  private current: AlertRule[] = []

  constructor(
    private readonly store: AlertStore,
    private readonly out: AlertOutputs
  ) {}

  get rules(): AlertRule[] {
    return this.current
  }

  async load(): Promise<void> {
    this.apply(await this.store.rules())
  }

  // The broker process holds nothing after a restart.
  resend(): void {
    this.out.watch(this.current.filter((r) => r.active))
  }

  // null once saved, otherwise why not.
  async add(input: unknown): Promise<string | null> {
    const rule = checkNewRule(input)
    if (!rule) return 'That is not a complete alert: it needs a symbol, above or below, and a level'
    this.apply(await this.store.add(rule))
    return null
  }

  async update(id: unknown, input: unknown): Promise<void> {
    const changes = checkChanges(input)
    if (typeof id !== 'string' || !changes) throw new Error('Not a change to an alert')
    this.apply(await this.store.update(id, changes))
  }

  async remove(id: unknown): Promise<void> {
    if (typeof id !== 'string') throw new Error('Not an alert')
    this.apply(await this.store.remove(id))
  }

  async fired(firing: AlertFiring): Promise<void> {
    const rule = this.current.find((r) => r.id === firing.ruleId)
    // Switched off or deleted while the firing was on its way from the broker process.
    if (!rule?.active) return
    const price = `${rule.price === 'mid' ? 'Mid' : 'Last'} ${formatLevel(firing.price)}`
    const body = [`${price} at ${easternTime(firing.at)} ET`, rule.note].filter(Boolean).join('\n')
    this.out.notify(describeRule(firing), body)
    if (rule.once) this.apply(await this.store.update(rule.id, { active: false }))
    this.out.fired(await this.store.log(firing))
  }

  private apply(rules: AlertRule[]): void {
    this.current = rules
    this.resend()
    this.out.rules(rules)
  }
}
