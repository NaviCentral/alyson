import { SESSION_TAGS, type TradingSession } from '../../../shared/quotes'

// Marks a price that comes from outside regular hours; nothing for a regular-hours trade.
export function SessionTag({
  session,
  title
}: {
  session: TradingSession | null | undefined
  title?: string
}): React.JSX.Element | null {
  if (!session || session === 'regular') return null
  return (
    <span className={`session-tag ${session}`} title={title}>
      {SESSION_TAGS[session]}
    </span>
  )
}
