import { useEffect } from 'react'
import { TEXT_SCALE } from '../../../shared/state'
import { useAppState } from '../store'

export function useTheme(): void {
  const theme = useAppState((s) => s.theme)
  const textSize = useAppState((s) => s.textSize)

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = theme === 'system' ? 'dark' : theme
    root.style.setProperty('--text-scale', String(TEXT_SCALE[textSize]))
  }, [theme, textSize])
}
