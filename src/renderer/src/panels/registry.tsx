import type { Panel, PanelType } from '../../../shared/layout'
import type { LayoutKey } from '../../../shared/state'
import { AlertsPanel } from './AlertsPanel'
import { ChainPanel } from './ChainPanel'
import { ChartPanel } from './ChartPanel'
import { Placeholder } from './placeholders'
import { PositionsPanel } from './PositionsPanel'
import { WatchlistPanel } from './WatchlistPanel'

export interface PanelProps {
  panel: Panel
  // The layout the panel is in, for actions that name it, such as updateChart.
  layoutKey: LayoutKey
}

// Each panel type's component. Streams replace placeholders with real panels. A panel fills its
// group's body; PanelHeader (layout/PanelHeader) adds a sub-title or controls to the header.
export const PANELS: Record<PanelType, (props: PanelProps) => React.JSX.Element> = {
  watchlist: WatchlistPanel,
  chart: ChartPanel,
  chain: ChainPanel,
  positions: PositionsPanel,
  orders: Placeholder,
  ticket: Placeholder,
  alerts: AlertsPanel,
  research: Placeholder,
  library: Placeholder,
  news: Placeholder,
  journal: Placeholder
}
