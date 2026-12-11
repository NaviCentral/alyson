import type { ModuleId, TextSize, ThemeChoice } from '../../../shared/state'

export const MODULE_LABELS: Record<ModuleId, string> = { trade: 'Trade', study: 'Study' }

export const THEME_OPTIONS: { id: ThemeChoice; label: string; hint: string }[] = [
  { id: 'dark', label: 'Dark', hint: 'Deep navy glass' },
  { id: 'light', label: 'Light', hint: 'For bright rooms' },
  { id: 'colorblind', label: 'Colorblind', hint: 'Blue and orange candles' },
  { id: 'high-contrast', label: 'High contrast', hint: 'Strong edges, no effects' },
  { id: 'system', label: 'Follow system', hint: 'Dark or light with the OS' }
]

export function themeLabel(theme: ThemeChoice): string {
  return THEME_OPTIONS.find((o) => o.id === theme)?.label ?? 'Custom'
}

export const TEXT_SIZE_LABELS: Record<TextSize, string> = {
  smallest: 'Smallest',
  small: 'Small',
  normal: 'Normal',
  bigger: 'Bigger',
  biggest: 'Biggest'
}
