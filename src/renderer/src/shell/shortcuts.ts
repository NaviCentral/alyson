import { useEffect, useEffectEvent } from 'react'
import type { Action, WindowState } from '../../../shared/state'
import { currentWindowId, dispatch, hostInfo } from '../store'

export const isMac = (): boolean => hostInfo().platform === 'darwin'

// The platform's main modifier: Command on macOS, Ctrl elsewhere.
export const primaryKey = (): string => (isMac() ? '⌘' : 'Ctrl')

// Written the platform's way: ⌘1 on macOS, Ctrl+1 on Windows.
export const keyText = (...keys: string[]): string => keys.join(isMac() ? '' : '+')

export interface ShortcutGroup {
  title: string
  shortcuts: { keys: string[]; action: string }[]
}

// Every shortcut in the app, for the Keyboard settings. The command bar's own keys belong to it.
export function shortcutGroups(): ShortcutGroup[] {
  const mod = primaryKey()
  return [
    {
      title: 'Modules',
      shortcuts: [
        { keys: [mod, '1'], action: 'Show Trade' },
        { keys: [mod, '2'], action: 'Show Study' },
        { keys: [mod, '\\'], action: 'Side by side on or off' }
      ]
    },
    {
      title: 'Command bar',
      shortcuts: [{ keys: ['Ctrl', '`'], action: 'Show or hide the command bar' }]
    },
    {
      title: 'Window',
      shortcuts: [
        isMac()
          ? { keys: ['Ctrl', '⌘', 'F'], action: 'Full screen on or off' }
          : { keys: ['F11'], action: 'Full screen on or off' },
        { keys: ['Esc'], action: 'Close settings or a dialog' }
      ]
    }
  ]
}

// Codes rather than keys, so the shortcuts sit in the same place on every keyboard layout.
function actionFor(event: KeyboardEvent, win: WindowState): Action | undefined {
  const id = currentWindowId()
  if (event.code === 'Digit1') return { type: 'showModule', window: id, module: 'trade' }
  if (event.code === 'Digit2') return { type: 'showModule', window: id, module: 'study' }
  if (event.code === 'Backslash' && win.modules.length > 1) {
    return { type: 'setView', window: id, view: win.view === 'split' ? 'single' : 'split' }
  }
  return undefined
}

export function useShellShortcuts(win: WindowState): void {
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const primary = isMac() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
    if (!primary || event.altKey || event.shiftKey) return
    const action = actionFor(event, win)
    if (!action) return
    event.preventDefault()
    dispatch(action)
  })

  useEffect(() => {
    const listener = (event: KeyboardEvent): void => onKey(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])
}
