import { watchedPrice, type AlertFiring, type AlertRule } from '../shared/alerts'
import type { Quote } from '../shared/broker'

// A price this close to the level counts as at it: the middle of a bid and ask can land a hair
// short of a level it has reached.
const AT_LEVEL = 1e-9

// How far back across the level the price has to go before a repeating rule can fire again, so
// a price bouncing between two ticks at the level fires once and not on every bounce. A tick and
// a half (US stocks trade in cents above $1 and in hundredths of a cent below), or one basis
// point of the level if that is more.
function rearmMargin(level: number): number {
  const tick = level < 1 ? 0.0001 : 0.01
  return Math.max(1.5 * tick, level * 0.0001)
}

interface Watch {
  rule: AlertRule
  margin: number
  // Whether reaching the level fires now. A rule starts armed, so one set while the price is
  // already past its level fires on the first price. The state lives only in this process, so a
  // repeating rule still past its level fires again after the app restarts.
  armed: boolean
}

// A rule keeps its state through a new set of rules unless what it watches has changed.
const stateKey = (r: AlertRule): string =>
  `${r.id}|${r.symbol}|${r.condition}|${r.level}|${r.price}`

// Steps a rule on one price; true if it fires.
function step(watch: Watch, price: number): boolean {
  const { condition, level } = watch.rule
  // At or past the level in the rule's direction when this is not negative.
  const past = condition === 'above' ? price - level : level - price
  if (!watch.armed) {
    if (past < -watch.margin) watch.armed = true
    return false
  }
  if (past < -AT_LEVEL) return false
  watch.armed = false
  return true
}

// Checks every quote against the active rules. Runs on every quote, so it does no more than a
// map lookup for a symbol without rules.
export class AlertEngine {
  private bySymbol = new Map<string, Watch[]>()
  // One-time rules that have fired, until the main process has switched them off. A set of
  // rules sent before it heard of the firing cannot make one fire twice.
  private readonly spent = new Set<string>()

  // Takes a new set of rules and checks them against the quotes already held, because outside
  // trading hours a symbol may not tick again for hours. Returns the rules that fire.
  setRules(
    rules: readonly AlertRule[],
    held: (symbol: string) => Quote | undefined = () => undefined,
    now = Date.now()
  ): AlertFiring[] {
    const previous = new Map<string, Watch>()
    for (const watches of this.bySymbol.values()) {
      for (const watch of watches) previous.set(stateKey(watch.rule), watch)
    }
    const active = new Set<string>()
    this.bySymbol = new Map()
    for (const rule of rules) {
      if (!rule.active) continue
      active.add(rule.id)
      if (this.spent.has(rule.id)) continue
      const watch: Watch = {
        rule,
        margin: rearmMargin(rule.level),
        armed: previous.get(stateKey(rule))?.armed ?? true
      }
      const watches = this.bySymbol.get(rule.symbol)
      if (watches) watches.push(watch)
      else this.bySymbol.set(rule.symbol, [watch])
    }
    for (const id of this.spent) if (!active.has(id)) this.spent.delete(id)
    // A rule that kept its state has already seen the held quote, and stepping on the same price
    // twice changes nothing.
    const firings: AlertFiring[] = []
    for (const symbol of [...this.bySymbol.keys()]) {
      const quote = held(symbol)
      if (quote) firings.push(...this.check(quote, now))
    }
    return firings
  }

  // The rules this quote fires, if any.
  onQuote(quote: Quote): AlertFiring[] {
    return this.check(quote, quote.time)
  }

  private check(quote: Quote, at: number): AlertFiring[] {
    const watches = this.bySymbol.get(quote.symbol)
    if (!watches) return []
    const firings: AlertFiring[] = []
    for (const watch of watches) {
      const price = watchedPrice(quote, watch.rule.price)
      if (price === null || !step(watch, price)) continue
      const { id, symbol, condition, level, once } = watch.rule
      firings.push({ ruleId: id, symbol, condition, level, price, at })
      if (once) this.spent.add(id)
    }
    if (firings.length && this.spent.size) {
      const left = watches.filter((w) => !this.spent.has(w.rule.id))
      if (left.length) this.bySymbol.set(quote.symbol, left)
      else this.bySymbol.delete(quote.symbol)
    }
    return firings
  }
}
