import { useLayoutEffect, useSyncExternalStore } from 'react'
import {
  BUILTIN_THEMES,
  TEXT_SCALE,
  type BuiltinTheme,
  type ThemeChoice
} from '../../../shared/state'
import { useAppState } from '../store'

// 'system' follows the OS live: high contrast when the OS asks for more contrast (macOS
// "Increase contrast", or a Windows contrast theme, which turns on forced colours), otherwise
// dark or light from the OS appearance. An explicit theme choice ignores all three settings.
// This relies on Electron's nativeTheme.themeSource staying 'system' while the choice is 'system'.
const moreContrast = matchMedia('(prefers-contrast: more), (forced-colors: active)')
const prefersDark = matchMedia('(prefers-color-scheme: dark)')

function systemTheme(): BuiltinTheme {
  if (moreContrast.matches) return 'high-contrast'
  return prefersDark.matches ? 'dark' : 'light'
}

function subscribeSystem(onChange: () => void): () => void {
  moreContrast.addEventListener('change', onChange)
  prefersDark.addEventListener('change', onChange)
  return () => {
    moreContrast.removeEventListener('change', onChange)
    prefersDark.removeEventListener('change', onChange)
  }
}

const isBuiltin = (choice: string): choice is BuiltinTheme =>
  (BUILTIN_THEMES as readonly string[]).includes(choice)

// Custom themes are not built yet; until they are, a custom choice shows the dark theme.
function resolveTheme(choice: ThemeChoice, system: BuiltinTheme): BuiltinTheme {
  if (choice === 'system') return system
  return isBuiltin(choice) ? choice : 'dark'
}

// The theme on screen. Anything that copies token values out of CSS (a canvas chart, say) must
// re-read them when this or the text size changes: under 'system' the OS can change the theme
// without any change to app state.
export function useResolvedTheme(): BuiltinTheme {
  const choice = useAppState((s) => s.theme)
  const system = useSyncExternalStore(subscribeSystem, systemTheme)
  return resolveTheme(choice, system)
}

export function useTheme(): void {
  const theme = useResolvedTheme()
  const textSize = useAppState((s) => s.textSize)

  // A layout effect, so the first paint and every switch already show the new tokens.
  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.theme = theme
    root.style.setProperty('--text-scale', String(TEXT_SCALE[textSize]))
  }, [theme, textSize])
}
