import { EmptyState } from '../components/EmptyState'
import { requestUi } from '../ui'
import type { EmptyMessage } from './useDailyBars'

const ICONS: Record<EmptyMessage['icon'], React.JSX.Element> = {
  key: (
    <>
      <circle cx="8" cy="15.5" r="4" />
      <path d="M11 12.5l8.5-8.5M16.5 7l3 3M14 9.5l2 2" />
    </>
  ),
  chart: <path d="M3.5 18l5-6 4 3.5 5.5-8 2.5 2" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  alert: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5v5.5M12 16.3v.2" />
    </>
  )
}

export function MarketEmpty({ message }: { message: EmptyMessage }): React.JSX.Element {
  return (
    <div className="market-empty" role="status">
      <EmptyState icon={ICONS[message.icon]} heading={message.title}>
        {message.detail}
        {message.needsKey && (
          <button type="button" onClick={() => requestUi('settings')}>
            Open settings
          </button>
        )}
      </EmptyState>
    </div>
  )
}
