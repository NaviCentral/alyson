import type { ChartSpec } from './chart'
import type { LayoutFit, LayoutNode, PanelType } from './layout'

export const MODULES = ['trade', 'study'] as const
export type ModuleId = (typeof MODULES)[number]

export const TEXT_SIZES = ['smallest', 'small', 'normal', 'bigger', 'biggest'] as const
export type TextSize = (typeof TEXT_SIZES)[number]

export const TEXT_SCALE: Record<TextSize, number> = {
  smallest: 0.85,
  small: 0.92,
  normal: 1,
  bigger: 1.12,
  biggest: 1.25
}

export const BUILTIN_THEMES = ['dark', 'light', 'colorblind', 'high-contrast'] as const
export type BuiltinTheme = (typeof BUILTIN_THEMES)[number]
export type ThemeChoice = BuiltinTheme | 'system' | `custom:${string}`

export type ViewMode = 'single' | 'split'

export type WindowId = 'main' | `detached:${ModuleId}`

export interface WindowState {
  modules: ModuleId[]
  activeModule: ModuleId
  view: ViewMode
  // Share of the width given to modules[0] in split view.
  splitRatio: number
  focusedSymbol: string | null
  commandBar: boolean
  fullScreen: boolean
}

export type LayoutKey = `${ModuleId}:${LayoutFit}`

// The layout a window shows for its active module.
export function visibleLayoutKey(window: WindowState): LayoutKey {
  return `${window.activeModule}:${window.view === 'split' ? 'split' : 'full'}`
}

export interface AppState {
  // Identifies the current arrangement of screens; layouts and text size are kept per arrangement.
  displayKey: string
  theme: ThemeChoice
  textSize: TextSize
  windows: Partial<Record<WindowId, WindowState>>
  layouts: Partial<Record<LayoutKey, LayoutNode>>
}

export type Action =
  | { type: 'focusSymbol'; window: WindowId; symbol: string }
  | { type: 'showModule'; window: WindowId; module: ModuleId }
  | { type: 'setView'; window: WindowId; view: ViewMode }
  | { type: 'setSplitRatio'; window: WindowId; ratio: number }
  | { type: 'setCommandBar'; window: WindowId; visible: boolean }
  | { type: 'setFullScreen'; window: WindowId; fullScreen: boolean }
  | { type: 'detachModule'; module: ModuleId }
  | { type: 'dockModule'; module: ModuleId }
  | { type: 'setTheme'; theme: ThemeChoice }
  | { type: 'setTextSize'; size: TextSize }
  | { type: 'stepTextSize'; step: 1 | -1 }
  | { type: 'setLayout'; key: LayoutKey; layout: LayoutNode }
  | { type: 'updateChart'; key: LayoutKey; panelId: string; chart: Partial<ChartSpec> }
  // Brings a panel of this type to the front in the window's active layout, adding one if needed.
  | { type: 'showPanel'; window: WindowId; panel: PanelType }
