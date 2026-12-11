import { PANEL_SPECS, type Panel, type PanelType } from '../../../shared/layout'
import type { LayoutKey } from '../../../shared/state'
import { useWindow } from '../store'
import { ChartPanel } from './ChartPanel'
import { WatchlistPanel } from './WatchlistPanel'

export interface PanelProps {
  panel: Panel
  // The layout the panel is in, for actions that name it, such as updateChart.
  layoutKey: LayoutKey
}

function Placeholder({ panel }: PanelProps): React.JSX.Element {
  return <div className="panel-placeholder">{PANEL_SPECS[panel.type].title}</div>
}

// Each panel type's component. Streams replace placeholders with real panels.
export const PANELS: Record<PanelType, (props: PanelProps) => React.JSX.Element> = {
  watchlist: WatchlistPanel,
  chart: ChartPanel,
  positions: Placeholder,
  orders: Placeholder,
  ticket: Placeholder,
  alerts: Placeholder,
  research: Placeholder,
  library: Placeholder,
  news: Placeholder,
  journal: Placeholder
}

// Stopgap until stream B's layout, which passes the real key: default panel ids start with
// their module.
export function PanelView({ panel }: { panel: Panel }): React.JSX.Element {
  const view = useWindow().view
  const layoutKey = `${panel.id.split('-')[0]}:${view === 'split' ? 'split' : 'full'}` as LayoutKey
  const Component = PANELS[panel.type]
  return (
    <section className="panel">
      <Component panel={panel} layoutKey={layoutKey} />
    </section>
  )
}
