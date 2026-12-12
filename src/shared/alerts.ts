// Price alerts, evaluated by fixed code in the broker process against every quote as it
// arrives. Stream A builds the engine, storage, commands and panel on these types.

export interface AlertRule {
  id: string
  symbol: string
  // 'above' fires when the price moves from below `level` to at or above it; 'below' the reverse.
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

export interface AlertFiring {
  ruleId: string
  symbol: string
  condition: AlertRule['condition']
  level: number
  // The price that crossed the level.
  price: number
  // Milliseconds since the epoch.
  at: number
}
