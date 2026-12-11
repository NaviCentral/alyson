import { createContext, useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

interface Slots {
  sub: HTMLElement | null
  actions: HTMLElement | null
}

const SlotContext = createContext<Slots>({ sub: null, actions: null })

export function PanelSlots({ slots, children }: { slots: Slots; children: ReactNode }): ReactNode {
  return <SlotContext value={slots}>{children}</SlotContext>
}

// Lets a panel put content in its group's header while it is the tab shown: `sub` beside the
// title (such as "Core" for a watchlist), `children` at the right (legend, range buttons).
export function PanelHeader({
  sub,
  children
}: {
  sub?: ReactNode
  children?: ReactNode
}): ReactNode {
  const slots = useContext(SlotContext)
  return (
    <>
      {sub && slots.sub && createPortal(sub, slots.sub)}
      {children && slots.actions && createPortal(children, slots.actions)}
    </>
  )
}
