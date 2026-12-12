import type { ChartSpec } from './chart'

export const PANEL_TYPES = [
  'watchlist',
  'chart',
  'chain',
  'positions',
  'orders',
  'ticket',
  'alerts',
  'research',
  'library',
  'builder',
  'news',
  'journal'
] as const

export type PanelType = (typeof PANEL_TYPES)[number]

export interface PanelTypeSpec {
  title: string
  // Smallest usable size in em, so a larger text size folds panels sooner instead of clipping them.
  minWidthEm: number
  minHeightEm: number
  // Lower priority folds into a neighbouring tab group first when space runs out.
  priority: number
}

export const PANEL_SPECS: Record<PanelType, PanelTypeSpec> = {
  chart: { title: 'Chart', minWidthEm: 30, minHeightEm: 16, priority: 100 },
  ticket: { title: 'Order ticket', minWidthEm: 20, minHeightEm: 22, priority: 90 },
  watchlist: { title: 'Watchlist', minWidthEm: 18, minHeightEm: 12, priority: 80 },
  chain: { title: 'Option chain', minWidthEm: 28, minHeightEm: 14, priority: 75 },
  positions: { title: 'Positions', minWidthEm: 30, minHeightEm: 8, priority: 70 },
  research: { title: 'Research', minWidthEm: 28, minHeightEm: 16, priority: 70 },
  alerts: { title: 'Alerts', minWidthEm: 18, minHeightEm: 8, priority: 60 },
  orders: { title: 'Orders', minWidthEm: 30, minHeightEm: 8, priority: 50 },
  library: { title: 'Library', minWidthEm: 18, minHeightEm: 12, priority: 50 },
  builder: { title: 'Chart builder', minWidthEm: 26, minHeightEm: 16, priority: 55 },
  news: { title: 'News', minWidthEm: 24, minHeightEm: 10, priority: 40 },
  journal: { title: 'Journal', minWidthEm: 24, minHeightEm: 10, priority: 30 }
}

export interface Panel {
  id: string
  type: PanelType
  chart?: ChartSpec
}

export interface TabGroup {
  kind: 'tabs'
  panels: Panel[]
  active: number
}

export interface Split {
  kind: 'split'
  direction: 'row' | 'column'
  children: LayoutNode[]
  // Proportions of the split's length, summing to 1.
  sizes: number[]
}

export type LayoutNode = Split | TabGroup

export type LayoutFit = 'full' | 'split'
