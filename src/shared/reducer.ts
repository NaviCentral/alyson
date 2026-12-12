import { newPanel } from './defaults'
import { panelsOf } from './fit'
import type { LayoutNode, Panel, PanelType, TabGroup } from './layout'
import {
  MODULES,
  TEXT_SIZES,
  visibleLayoutKey,
  type Action,
  type AppState,
  type WindowId,
  type WindowState
} from './state'

function mapPanels(node: LayoutNode, fn: (panel: Panel) => Panel): LayoutNode {
  return node.kind === 'tabs'
    ? { ...node, panels: node.panels.map(fn) }
    : { ...node, children: node.children.map((child) => mapPanels(child, fn)) }
}

const groupsOf = (node: LayoutNode): TabGroup[] =>
  node.kind === 'tabs' ? [node] : node.children.flatMap(groupsOf)

function replaceGroup(node: LayoutNode, old: TabGroup, next: TabGroup): LayoutNode {
  if (node === old) return next
  return node.kind === 'tabs'
    ? node
    : { ...node, children: node.children.map((child) => replaceGroup(child, old, next)) }
}

// The first panel of the type comes to the front of its tab group. With none, a new one joins
// the chart's group, or the first group, so a layout saved before the type existed gains it.
function showPanel(layout: LayoutNode, type: PanelType, module: string): LayoutNode {
  const groups = groupsOf(layout)
  const holder = groups.find((g) => g.panels.some((p) => p.type === type))
  if (holder) {
    const active = holder.panels.findIndex((p) => p.type === type)
    return active === holder.active ? layout : replaceGroup(layout, holder, { ...holder, active })
  }
  const host = groups.find((g) => g.panels.some((p) => p.type === 'chart')) ?? groups[0]
  const ids = new Set(panelsOf(layout).map((p) => p.id))
  let id = `${module}-${type}`
  for (let n = 2; ids.has(id); n++) id = `${module}-${type}-${n}`
  const panels = [...host.panels, { ...newPanel(module, type), id }]
  return replaceGroup(layout, host, { ...host, panels, active: panels.length - 1 })
}

function updateWindow(
  state: AppState,
  id: WindowId,
  fn: (w: WindowState) => WindowState
): AppState {
  const current = state.windows[id]
  return current ? { ...state, windows: { ...state.windows, [id]: fn(current) } } : state
}

export function reduce(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'focusSymbol':
      return updateWindow(state, action.window, (w) => ({
        ...w,
        focusedSymbol: action.symbol.toUpperCase()
      }))

    case 'showModule':
      return updateWindow(state, action.window, (w) =>
        w.modules.includes(action.module) ? { ...w, activeModule: action.module } : w
      )

    case 'setView':
      return updateWindow(state, action.window, (w) =>
        action.view === 'split' && w.modules.length < 2 ? w : { ...w, view: action.view }
      )

    case 'setSplitRatio':
      return updateWindow(state, action.window, (w) => ({
        ...w,
        splitRatio: Math.min(0.8, Math.max(0.2, action.ratio))
      }))

    case 'setCommandBar':
      return updateWindow(state, action.window, (w) => ({ ...w, commandBar: action.visible }))

    case 'setFullScreen':
      return updateWindow(state, action.window, (w) => ({ ...w, fullScreen: action.fullScreen }))

    case 'detachModule': {
      const main = state.windows.main
      if (!main || !main.modules.includes(action.module) || main.modules.length < 2) return state
      const remaining = main.modules.filter((m) => m !== action.module)
      return {
        ...state,
        windows: {
          ...state.windows,
          main: { ...main, modules: remaining, activeModule: remaining[0], view: 'single' },
          [`detached:${action.module}`]: {
            ...main,
            modules: [action.module],
            activeModule: action.module,
            view: 'single',
            fullScreen: false
          }
        }
      }
    }

    case 'dockModule': {
      const main = state.windows.main
      const id: WindowId = `detached:${action.module}`
      if (!main || !state.windows[id]) return state
      const windows = { ...state.windows }
      delete windows[id]
      windows.main = {
        ...main,
        modules: MODULES.filter((m) => m === action.module || main.modules.includes(m)),
        activeModule: action.module
      }
      return { ...state, windows }
    }

    case 'setTheme':
      return { ...state, theme: action.theme }

    case 'setTextSize':
      return { ...state, textSize: action.size }

    case 'stepTextSize': {
      const i = TEXT_SIZES.indexOf(state.textSize) + action.step
      return { ...state, textSize: TEXT_SIZES[Math.min(TEXT_SIZES.length - 1, Math.max(0, i))] }
    }

    case 'setLayout':
      return { ...state, layouts: { ...state.layouts, [action.key]: action.layout } }

    case 'updateChart': {
      const layout = state.layouts[action.key]
      if (!layout) return state
      const next = mapPanels(layout, (p) =>
        p.id === action.panelId && p.chart ? { ...p, chart: { ...p.chart, ...action.chart } } : p
      )
      return { ...state, layouts: { ...state.layouts, [action.key]: next } }
    }

    case 'showPanel': {
      const window = state.windows[action.window]
      if (!window) return state
      const key = visibleLayoutKey(window)
      const layout = state.layouts[key]
      const next = layout && showPanel(layout, action.panel, window.activeModule)
      return next && next !== layout
        ? { ...state, layouts: { ...state.layouts, [key]: next } }
        : state
    }
  }
}
