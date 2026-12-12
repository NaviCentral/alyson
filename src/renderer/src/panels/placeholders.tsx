import type { ReactNode } from 'react'
import { PANEL_SPECS, type PanelType } from '../../../shared/layout'
import { DataTable, type Column } from '../components/DataTable'
import { EmptyState } from '../components/EmptyState'
import type { PanelProps } from './registry'

interface Coming {
  icon: ReactNode
  heading: string
  text: string
  // Table panels show their columns, so the panel already looks like itself.
  columns?: Array<[header: string, priority: number, numeric?: boolean]>
}

const COMING: Record<PanelType, Coming> = {
  watchlist: {
    icon: <path d="M4 7h7M4 12h7M4 17h5M14 15.5l2.5-3 2 2L21 10" />,
    heading: 'No symbols yet',
    text: 'Watchlists with prices arrive later in Phase 1, with Massive daily data.',
    columns: [
      ['Symbol', 100],
      ['Last', 90, true],
      ['Chg %', 80, true],
      ['Volume', 40, true],
      ['30 days', 30]
    ]
  },
  chart: {
    icon: <path d="M7 3.5v17M5 7.5h4v8H5zM17 3v14M15 6h4v7h-4z" />,
    heading: 'No chart yet',
    text: 'Charts arrive later in Phase 1, with Massive daily data. Try AAPL C 6M in the command bar.'
  },
  chain: {
    icon: <path d="M3.5 6h6M14.5 6h6M3.5 12h6M14.5 12h6M3.5 18h6M14.5 18h6M12 3.5v17" />,
    heading: 'No option chain yet',
    text: 'Option chains with streamed greeks arrive in Phase 2 with the Tastytrade connection.'
  },
  positions: {
    icon: <path d="M12 3.5 3.5 8l8.5 4.5L20.5 8zM3.5 12l8.5 4.5 8.5-4.5M3.5 16l8.5 4.5 8.5-4.5" />,
    heading: 'No positions yet',
    text: 'Live positions arrive in Phase 2 with the Tastytrade connection.',
    columns: [
      ['Symbol', 100],
      ['Qty', 90, true],
      ['Avg cost', 50, true],
      ['Last', 80, true],
      ['Day P/L', 70, true],
      ['Total P/L', 60, true],
      ['Return', 40, true]
    ]
  },
  orders: {
    icon: <path d="M9 3.5h6v3H9zM7.5 5H5.5v15.5h13V5h-2M8.5 11h7M8.5 14.5h7M8.5 18h4" />,
    heading: 'No orders yet',
    text: 'Working and filled orders arrive in Phase 4, when order execution starts.',
    columns: [
      ['Symbol', 100],
      ['Side', 90],
      ['Qty', 80, true],
      ['Type', 50],
      ['Limit', 70, true],
      ['Status', 85],
      ['Time', 40, true]
    ]
  },
  ticket: {
    icon: (
      <path d="M4 6.5h16V10a2 2 0 0 0 0 4v3.5H4V14a2 2 0 0 0 0-4zM14.5 6.5v2M14.5 11v2M14.5 15.5v2" />
    ),
    heading: 'Order ticket',
    text: 'The order ticket arrives in Phase 4. Fixed checks and your keypress approve every order.'
  },
  alerts: {
    icon: <path d="M6 16v-5a6 6 0 0 1 12 0v5l1.8 2.4H4.2zM10.2 21a2 2 0 0 0 3.6 0" />,
    heading: 'No alerts yet',
    text: 'Price and level alerts arrive in Phase 2, with desktop notifications and an alert log.'
  },
  research: {
    icon: (
      <path d="M4 4.5h16v11.5H9.5L4 20.5zM12 7.5l.9 1.9 1.9.9-1.9.9-.9 1.9-.9-1.9-1.9-.9 1.9-.9z" />
    ),
    heading: 'Research with Claude',
    text: 'The research conversation arrives in Phase 3. What you build here is saved for Trade.'
  },
  library: {
    icon: <path d="M4 4h4v16H4zM9.5 4h4v16h-4zM15 5.2l3.7-1 3.3 14.6-3.7 1z" />,
    heading: 'Library is empty',
    text: 'Saved macros and templates arrive in Phase 3, built in Study and run in Trade.'
  },
  builder: {
    icon: <path d="M4 19.5h16M6.5 16V9.5M11 16V5M15.5 16v-4M19 4.5l-3 3M13 8l3-3 3 3" />,
    heading: 'Chart builder',
    text: 'Build a chart and save it as a template, arriving in Phase 3.'
  },
  news: {
    icon: (
      <path d="M4 5h12.5v14H6a2 2 0 0 1-2-2zM16.5 9H20v8a2 2 0 0 1-2 2M7 8.5h6.5M7 12h6.5M7 15.5h4" />
    ),
    heading: 'No news yet',
    text: 'News from your sources, and the morning and nightly briefings, arrive in Phase 6.'
  },
  journal: {
    icon: <path d="M6 3h11a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6zM9 3v18M12 8h3M12 11.5h3" />,
    heading: 'Journal is empty',
    text: 'A journal of suggestions and how they turned out arrives in Phase 7.'
  }
}

export function Placeholder({ panel }: PanelProps): React.JSX.Element {
  const coming = COMING[panel.type]
  const empty = (
    <EmptyState icon={coming.icon} heading={coming.heading}>
      {/* A no-break space keeps "Phase" and its number on one line. */}
      {coming.text.replace(/Phase (\d)/, 'Phase $1')}
    </EmptyState>
  )
  if (!coming.columns) return empty
  const columns = coming.columns.map(([header, priority, numeric]): Column<never> => ({
    id: header,
    header,
    priority,
    numeric,
    render: () => null
  }))
  return (
    <DataTable
      columns={columns}
      rows={[]}
      rowKey={() => ''}
      empty={empty}
      label={PANEL_SPECS[panel.type].title}
    />
  )
}
