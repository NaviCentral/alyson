import './EmptyState.css'

import type { ReactNode } from 'react'

export function EmptyState({
  icon,
  heading,
  children
}: {
  // Paths for a 24 x 24 line icon.
  icon: ReactNode
  heading: string
  children: ReactNode
}): React.JSX.Element {
  return (
    <div className="empty-state">
      <svg className="empty-icon" viewBox="0 0 24 24" aria-hidden="true">
        {icon}
      </svg>
      <h3>{heading}</h3>
      <p>{children}</p>
    </div>
  )
}
