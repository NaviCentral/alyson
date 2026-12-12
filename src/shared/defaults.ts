import { DEFAULT_CHART } from './chart'
import type { LayoutNode, Panel, PanelType } from './layout'
import type { AppState, LayoutKey, WindowState } from './state'

export const newPanel = (module: string, type: PanelType): Panel =>
  type === 'chart'
    ? { id: `${module}-${type}`, type, chart: DEFAULT_CHART }
    : { id: `${module}-${type}`, type }

const tabs = (module: string, ...types: PanelType[]): LayoutNode => ({
  kind: 'tabs',
  panels: types.map((t) => newPanel(module, t)),
  active: 0
})

const row = (sizes: number[], ...children: LayoutNode[]): LayoutNode => ({
  kind: 'split',
  direction: 'row',
  children,
  sizes
})

const column = (sizes: number[], ...children: LayoutNode[]): LayoutNode => ({
  kind: 'split',
  direction: 'column',
  children,
  sizes
})

export const DEFAULT_LAYOUTS: Record<LayoutKey, LayoutNode> = {
  'trade:full': row(
    [0.2, 0.58, 0.22],
    tabs('trade', 'watchlist'),
    column([0.7, 0.3], tabs('trade', 'chart', 'chain'), tabs('trade', 'positions', 'orders')),
    column([0.56, 0.44], tabs('trade', 'ticket'), tabs('trade', 'alerts'))
  ),
  'trade:split': row(
    [0.62, 0.38],
    column([0.66, 0.34], tabs('trade', 'chart', 'chain'), tabs('trade', 'positions', 'orders')),
    column([0.45, 0.55], tabs('trade', 'watchlist'), tabs('trade', 'ticket', 'alerts'))
  ),
  'study:full': row(
    [0.2, 0.45, 0.35],
    tabs('study', 'library'),
    column([0.62, 0.38], tabs('study', 'chart', 'builder'), tabs('study', 'news', 'journal')),
    tabs('study', 'research')
  ),
  'study:split': column(
    [0.55, 0.45],
    tabs('study', 'research'),
    tabs('study', 'chart', 'builder', 'library', 'news', 'journal')
  )
}

export const MAIN_WINDOW: WindowState = {
  modules: ['trade', 'study'],
  activeModule: 'trade',
  view: 'single',
  splitRatio: 0.5,
  focusedSymbol: 'SPY',
  commandBar: true,
  fullScreen: false
}

export const DEFAULT_STATE: AppState = {
  displayKey: '',
  theme: 'dark',
  textSize: 'normal',
  windows: { main: MAIN_WINDOW },
  layouts: DEFAULT_LAYOUTS
}
