import { screen } from 'electron'
import { DEFAULT_LAYOUTS, DEFAULT_STATE, MAIN_WINDOW } from '../shared/defaults'
import { reduce } from '../shared/reducer'
import type { Action, AppState } from '../shared/state'
import { call } from './services'

type Listener = (state: AppState, previous: AppState) => void

let state: AppState = DEFAULT_STATE
const listeners = new Set<Listener>()
let saveTimer: NodeJS.Timeout | undefined

// Screens identified by size, position and scale rather than by id, which can change across restarts.
export function currentDisplayKey(): string {
  return screen
    .getAllDisplays()
    .map((d) => `${d.bounds.x},${d.bounds.y},${d.bounds.width}x${d.bounds.height}@${d.scaleFactor}`)
    .sort()
    .join('+')
}

export async function loadStore(): Promise<AppState> {
  const displayKey = currentDisplayKey()
  const saved = await call('loadState', displayKey).catch(() => null)
  state = {
    ...DEFAULT_STATE,
    ...saved,
    displayKey,
    layouts: { ...DEFAULT_LAYOUTS, ...saved?.layouts },
    windows: saved?.windows?.main ? saved.windows : { main: MAIN_WINDOW }
  }
  return state
}

export function getState(): AppState {
  return state
}

export function dispatch(action: Action): void {
  const previous = state
  state = reduce(state, action)
  if (state === previous) return
  for (const listener of listeners) listener(state, previous)
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => void call('saveState', state).catch(console.error), 400)
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export async function flushStore(): Promise<void> {
  clearTimeout(saveTimer)
  await call('saveState', state).catch(console.error)
}
