import type { LayoutNode, Panel } from '../../../shared/layout'
import type { AppState, LayoutKey, WindowState } from '../../../shared/state'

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

// The chart a command such as `AAPL C 6M` applies to. Stream B adds panel focus so the focused
// chart wins; until then it is the first chart in the window's visible layout.
export function chartTarget(state: AppState, window: WindowState): PanelTarget | null {
  const key = visibleLayoutKey(window)
  const layout = state.layouts[key]
  const chart = layout && findPanel(layout, (p) => p.type === 'chart')
  return chart ? { key, panelId: chart.id } : null
}
