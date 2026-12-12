import { useSyncExternalStore } from 'react'
import type { AlertLogEntry, AlertRule } from '../../../shared/alerts'

// The alert rules and log as this window knows them, kept for the window's lifetime so a panel
// that is folded away and back does not ask again.

const LOG_LIMIT = 200

interface Alerts {
  rules: AlertRule[]
  // Newest first.
  log: AlertLogEntry[]
  // The newest firing heard while this window was open, for its highlight.
  fresh: number | null
}

let alerts: Alerts = { rules: [], log: [], fresh: null }
let heardRules = false
let started = false
const listeners = new Set<() => void>()

function set(next: Partial<Alerts>): void {
  alerts = { ...alerts, ...next }
  listeners.forEach((l) => l())
}

// Firings can arrive while the log is loading, and the loaded log may hold them too.
function merge(entries: AlertLogEntry[]): AlertLogEntry[] {
  const byId = new Map([...alerts.log, ...entries].map((e) => [e.id, e]))
  return [...byId.values()].sort((a, b) => b.id - a.id).slice(0, LOG_LIMIT)
}

function start(): void {
  if (started) return
  started = true
  window.api.alerts.onRules((rules) => {
    heardRules = true
    set({ rules })
  })
  window.api.alerts.onFired((entry) => set({ log: merge([entry]), fresh: entry.id }))
  window.api.alerts
    .rules()
    .then((rules) => heardRules || set({ rules }))
    .catch(() => {})
  window.api.alerts
    .log(LOG_LIMIT)
    .then((log) => set({ log: merge(log) }))
    .catch(() => {})
}

function subscribe(listener: () => void): () => void {
  start()
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useAlerts(): Alerts {
  return useSyncExternalStore(subscribe, () => alerts)
}
