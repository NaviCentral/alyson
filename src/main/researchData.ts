import {
  subscriptionKey,
  type Account,
  type Balance,
  type Position,
  type Subscription
} from '../shared/broker'
import type { ResearchAccount } from '../shared/services'

// The main process's side of the research tools, without Electron so it can be tested.

// An account as Claude knows it: its name and the last four characters of its number.
export function accountLabel(account: Account): string {
  const tail = account.number.length > 4 ? account.number.slice(-4) : ''
  const name = (account.name.trim() || account.type).split(account.number).join(tail)
  return tail ? `${name} …${tail}` : name
}

// Each account's balance and positions with every full account number replaced by the
// account's label: in the fields that hold it, and in any text that happens to contain it, such
// as a nickname. Full numbers never reach the services process or Claude (CLAUDE.md, Secrets).
export function portfolioForResearch(
  accounts: readonly Account[],
  read: readonly { balance: Balance | null; positions: Position[] }[]
): ResearchAccount[] {
  const labels = accounts.map(accountLabel)
  const scrub = (text: string): string =>
    accounts.reduce(
      (out, account, i) => (account.number ? out.split(account.number).join(labels[i]) : out),
      text
    )
  return accounts.map((_, i) => {
    const { balance, positions } = read[i] ?? { balance: null, positions: [] }
    const account = labels[i]
    return {
      account,
      balance: balance && {
        account,
        netLiquidatingValue: balance.netLiquidatingValue,
        cash: balance.cash,
        equityBuyingPower: balance.equityBuyingPower,
        derivativeBuyingPower: balance.derivativeBuyingPower,
        updatedAt: balance.updatedAt
      },
      positions: positions.map((p) => ({
        account,
        symbol: scrub(p.symbol),
        streamerSymbol: p.streamerSymbol === null ? null : scrub(p.streamerSymbol),
        underlying: scrub(p.underlying),
        instrumentType: scrub(p.instrumentType),
        quantity: p.quantity,
        multiplier: p.multiplier,
        averageOpenPrice: p.averageOpenPrice,
        closePrice: p.closePrice,
        mark: p.mark
      }))
    }
  })
}

// An error from reading accounts can quote a request path, which holds the account number.
export function scrubAccounts(message: string, accounts: readonly Account[]): string {
  return accounts.reduce(
    (out, account) =>
      account.number ? out.split(account.number).join(accountLabel(account)) : out,
    message
  )
}

// Subscriptions the research conversation opened, held while Claude keeps asking for them and
// dropped once unused for a while, so a symbol asked about once does not stream all day.
export class HeldSubscriptions {
  private readonly held = new Map<string, { subscription: Subscription; used: number }>()

  constructor(
    private readonly apply: (subscriptions: Subscription[]) => void,
    // The stream allows 100 candle series per connection; windows need most of them.
    private readonly maxCandles = 4,
    private readonly now: () => number = Date.now
  ) {}

  get size(): number {
    return this.held.size
  }

  use(subscriptions: readonly Subscription[]): void {
    let changed = false
    const now = this.now()
    for (const subscription of subscriptions) {
      const key = subscriptionKey(subscription)
      changed ||= !this.held.has(key)
      this.held.set(key, { subscription, used: now })
    }
    const candles = [...this.held].filter(([, h]) => h.subscription.kind === 'candles')
    candles.sort((a, b) => a[1].used - b[1].used)
    for (const [key] of candles.slice(0, Math.max(0, candles.length - this.maxCandles))) {
      this.held.delete(key)
      changed = true
    }
    if (changed) this.send()
  }

  // Drops what has not been used for `idleMs`.
  sweep(idleMs: number): void {
    const cutoff = this.now() - idleMs
    let changed = false
    for (const [key, h] of this.held) {
      if (h.used < cutoff) {
        this.held.delete(key)
        changed = true
      }
    }
    if (changed) this.send()
  }

  private send(): void {
    this.apply([...this.held.values()].map((h) => h.subscription))
  }
}
