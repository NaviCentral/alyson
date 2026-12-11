import { PANEL_SPECS, type Panel, type PanelType } from '../../../shared/layout'

export interface PanelProps {
  panel: Panel
}

function Placeholder({ panel }: PanelProps): React.JSX.Element {
  return <div className="panel-placeholder">{PANEL_SPECS[panel.type].title}</div>
}

// Each panel type's component. Streams replace placeholders with real panels.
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

export function PanelView({ panel }: PanelProps): React.JSX.Element {
  const Component = PANELS[panel.type]
  return (
    <section className="panel">
      <Component panel={panel} />
    </section>
  )
}
