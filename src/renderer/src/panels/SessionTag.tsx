import { SESSION_NAMES, SESSION_TAGS, type TradingSession } from '../../../shared/quotes'

// Marks a price that comes from outside regular hours; nothing for a regular-hours trade.
export function SessionTag({
  session,
  detail
}: {
  session: TradingSession | null | undefined
  detail?: string
}): React.JSX.Element | null {
  if (!session || session === 'regular') return null
  return (
    <span
      className={`session-tag ${session}`}
      title={[`${SESSION_NAMES[session]} trade`, detail].filter(Boolean).join('\n')}
    >
      {SESSION_TAGS[session]}
    </span>
  )
}
