import { createContext, useContext } from 'react'
import type { LayoutNode } from '../../../shared/layout'
import type { LayoutKey } from '../../../shared/state'

export interface LayoutContextValue {
  layoutKey: LayoutKey
  // The saved layout; what is drawn is fitted from it.
  saved: LayoutNode
  emPx: number
  gap: number
  commit(next: LayoutNode): void
}

export const LayoutContext = createContext<LayoutContextValue | null>(null)

export function useLayout(): LayoutContextValue {
  const value = useContext(LayoutContext)
  if (!value) throw new Error('useLayout is only for components inside a LayoutView')
  return value
}
