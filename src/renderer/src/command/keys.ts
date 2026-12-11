// A key that types a character, as opposed to a shortcut. Space is left alone so it can still
// press a focused button.
export const isPrintable = (e: KeyboardEvent): boolean =>
  e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing

// Control on both systems: on macOS Cmd+` already cycles through windows. The physical key is
// matched because ` is a dead key on some layouts.
export const isBarToggle = (e: KeyboardEvent): boolean =>
  e.code === 'Backquote' && e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !e.repeat

// Typing belongs to a text field that has focus, or to a dialog open over the window.
export function keysTaken(): boolean {
  const el = document.activeElement
  if (
    el instanceof HTMLElement &&
    (el.isContentEditable || el.matches('input, textarea, select'))
  ) {
    return true
  }
  return document.querySelector(':modal, [aria-modal="true"]') !== null
}
