import { useSyncExternalStore } from 'react'
import type { BrokerStatus, LinkState } from '../../../shared/broker'

let status: BrokerStatus | null = null
const listeners = new Set<() => void>()
let started = false

function start(): void {
  if (started) return
  started = true
  const set = (next: BrokerStatus): void => {
    status = next
    listeners.forEach((l) => l())
  }
  window.api.broker.onStatus(set)
  window.api.broker
    .status()
    .then((first) => status ?? set(first))
    .catch(() => {})
}

function subscribe(listener: () => void): () => void {
  start()
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// null until the broker process first answers.
export function useBrokerStatus(): BrokerStatus | null {
  return useSyncExternalStore(subscribe, () => status)
}

export function describeLink(link: LinkState): string {
  switch (link.state) {
    case 'off':
      return 'Not connected'
    case 'connecting':
      return 'Connecting'
    case 'connected':
      return 'Connected'
    case 'retrying':
      return `Trying again: ${link.message}`
    case 'rejected':
      return link.message
  }
}
