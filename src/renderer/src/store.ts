import { useSyncExternalStore } from 'react'
import type { Action, AppState, WindowId, WindowState } from '../../shared/state'

let state: AppState
let windowId: WindowId
let host: { hostname: string; platform: string }
const listeners = new Set<() => void>()

export async function connectStore(): Promise<void> {
  const connection = await window.api.connect()
  state = connection.state
  windowId = connection.windowId
  host = { hostname: connection.hostname, platform: connection.platform }
  window.api.onState((next) => {
    state = next
    for (const listener of listeners) listener()
  })
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// The selector must return a value already in the state (or a primitive), not a new object,
// or React re-renders forever. The reducer keeps unchanged slices identical, so slices are safe.
export function useAppState<T>(selector: (state: AppState) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state))
}

export function useWindow(): WindowState {
  return useAppState((s) => s.windows[windowId]!)
}

export function currentWindowId(): WindowId {
  return windowId
}

// For event handlers that need the state at the moment they run, without re-rendering on it.
export function getState(): AppState {
  return state
}

// The machine name and Node platform ('darwin', 'win32'), fixed for the window's lifetime.
export function hostInfo(): { hostname: string; platform: string } {
  return host
}

export function dispatch(action: Action): void {
  window.api.dispatch(action)
}
