import type { AlertFiring, AlertRule } from '../shared/alerts'
import type { Quote } from '../shared/broker'

// Checks every quote against the active rules. Stream A builds it.
export class AlertEngine {
  setRules(rules: readonly AlertRule[]): void {
    void rules
  }

  // The rules this quote fires, if any.
  onQuote(quote: Quote): AlertFiring[] {
    void quote
    return []
  }
}
