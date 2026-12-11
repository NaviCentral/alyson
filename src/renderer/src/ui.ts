import type { UiRequest } from '../../shared/api'

export type { UiRequest }

const listeners = new Set<(request: UiRequest) => void>()

// Opens window-local UI (dialogs, popovers) from anywhere, such as a command or a shortcut.
export function requestUi(request: UiRequest): void {
  for (const listener of listeners) listener(request)
}

export function onUiRequest(listener: (request: UiRequest) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

window.api.onUi(requestUi)
