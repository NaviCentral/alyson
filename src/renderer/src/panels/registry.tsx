import type { Panel, PanelType } from '../../../shared/layout'
import type { LayoutKey } from '../../../shared/state'
import { AlertsPanel } from './AlertsPanel'
import { BuilderPanel } from './BuilderPanel'
import { ChainPanel } from './ChainPanel'
import { ChartPanel } from './ChartPanel'
import { LibraryPanel } from './LibraryPanel'
import { Placeholder } from './placeholders'
import { PositionsPanel } from './PositionsPanel'
import { ResearchPanel } from './ResearchPanel'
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
  research: ResearchPanel,
  library: LibraryPanel,
  builder: BuilderPanel,
  news: Placeholder,
  journal: Placeholder
}
