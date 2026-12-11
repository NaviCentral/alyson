import type { Panel, PanelType } from '../../../shared/layout'
import type { LayoutKey } from '../../../shared/state'
import { Placeholder } from './placeholders'

export interface PanelProps {
  panel: Panel
  // The layout the panel is in, for actions that name it, such as updateChart.
  layoutKey: LayoutKey
}

// Each panel type's component. Streams replace placeholders with real panels. A panel fills its
// group's body; PanelHeader (layout/PanelHeader) adds a sub-title or controls to the header.
export const PANELS: Record<PanelType, (props: PanelProps) => React.JSX.Element> = {
  watchlist: Placeholder,
  chart: Placeholder,
  positions: Placeholder,
  orders: Placeholder,
  ticket: Placeholder,
  alerts: Placeholder,
  research: Placeholder,
  library: Placeholder,
  news: Placeholder,
  journal: Placeholder
}
