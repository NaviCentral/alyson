import { useSyncExternalStore } from 'react'
import type { LayoutNode, Panel } from '../../../shared/layout'
import type { AppState, LayoutKey, WindowState } from '../../../shared/state'
import { currentWindowId, useAppState } from '../store'

export interface PanelTarget {
  key: LayoutKey
  panelId: string
}

export function findPanel(node: LayoutNode, match: (panel: Panel) => boolean): Panel | undefined {
  if (node.kind === 'tabs') return node.panels.find(match)
  for (const child of node.children) {
    const found = findPanel(child, match)
    if (found) return found
  }
  return undefined
}

export function visibleLayoutKey(window: WindowState): LayoutKey {
  return `${window.activeModule}:${window.view === 'split' ? 'split' : 'full'}`
}

// Every layout shown in the window, the active module's first.
export function visibleLayoutKeys(window: WindowState): LayoutKey[] {
  if (window.view !== 'split') return [visibleLayoutKey(window)]
  const modules = [window.activeModule, ...window.modules.filter((m) => m !== window.activeModule)]
  return modules.map((m) => `${m}:split` as const)
}

// Focus is per window, and each window is its own renderer, so it lives here and not in AppState.
let focused: PanelTarget | null = null
let lastChart: PanelTarget | null = null
const listeners = new Set<() => void>()

export function focusPanel(target: PanelTarget, panel: Panel): void {
  if (focused?.key === target.key && focused.panelId === target.panelId) return
  focused = target
  if (panel.type === 'chart') lastChart = target
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function shown(state: AppState, window: WindowState, target: PanelTarget | null): Panel | null {
  const layout =
    target && visibleLayoutKeys(window).includes(target.key) && state.layouts[target.key]
  return (layout && findPanel(layout, (p) => p.id === target.panelId)) || null
}

// The chart a command such as `AAPL C 6M` applies to: the chart focused last, if it is still
// shown, otherwise the first chart in the active module.
export function chartTarget(state: AppState, window: WindowState): PanelTarget | null {
  if (shown(state, window, lastChart)?.type === 'chart') return lastChart
  for (const key of visibleLayoutKeys(window)) {
    const layout = state.layouts[key]
    const chart = layout && findPanel(layout, (p) => p.type === 'chart')
    if (chart) return { key, panelId: chart.id }
  }
  return null
}

// The panel drawn with the focus ring. Until a panel is clicked, it is the chart commands go to.
export function focusedPanel(state: AppState, window: WindowState): PanelTarget | null {
  return shown(state, window, focused) ? focused : chartTarget(state, window)
}

// As `key/panelId`, a primitive, so components re-render only when focus really moves.
export function useFocusedPanel(): string | null {
  useSyncExternalStore(subscribe, () => focused)
  return useAppState((state) => {
    const target = focusedPanel(state, state.windows[currentWindowId()]!)
    return target && `${target.key}/${target.panelId}`
  })
}
