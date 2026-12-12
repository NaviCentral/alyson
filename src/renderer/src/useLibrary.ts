import { useSyncExternalStore } from 'react'
import type { LibraryItem } from '../../shared/library'

// The Library as this window knows it, kept for the window's lifetime. Every window hears each
// change, so an item saved in a detached Study window runs in Trade at once.

let items: LibraryItem[] = []
let heard = false
let started = false
const listeners = new Set<() => void>()

function set(next: LibraryItem[]): void {
  items = next
  listeners.forEach((l) => l())
}

function start(): void {
  if (started) return
  started = true
  window.api.library.onItems((next) => {
    heard = true
    set(next)
  })
  window.api.library
    .items()
    .then((next) => heard || set(next))
    .catch(() => {})
}

function subscribe(listener: () => void): () => void {
  start()
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useLibrary(): LibraryItem[] {
  return useSyncExternalStore(subscribe, () => items)
}

// For event handlers that need the Library at the moment they run.
export function getLibrary(): LibraryItem[] {
  start()
  return items
}
