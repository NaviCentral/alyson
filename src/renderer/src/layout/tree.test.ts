import { describe, expect, it } from 'vitest'
import { DEFAULT_LAYOUTS } from '../../../shared/defaults'
import { panelsOf } from '../../../shared/fit'
import type { LayoutNode } from '../../../shared/layout'
import { movePanel } from './tree'

const trade = DEFAULT_LAYOUTS['trade:full']
const ids = (node: LayoutNode): string[] =>
  panelsOf(node)
    .map((p) => p.id)
    .sort()

describe('movePanel', () => {
  it('never loses or duplicates a panel, whatever the drop', () => {
    const panels = panelsOf(trade).map((p) => p.id)
    for (const moved of panels) {
      for (const group of panels) {
        for (const drop of [
          { group },
          { group, before: group },
          { group, edge: 'left' as const },
          { group, edge: 'bottom' as const }
        ]) {
          expect(ids(movePanel(trade, moved, drop))).toEqual(ids(trade))
        }
      }
    }
  })

  it('splits a group and gives the new group half of its share', () => {
    const next = movePanel(trade, 'trade-alerts', { group: 'trade-watchlist', edge: 'right' })
    expect(next).toMatchObject({
      kind: 'split',
      direction: 'row',
      sizes: [0.1, 0.1, 0.58, 0.22],
      children: [
        { kind: 'tabs', panels: [{ id: 'trade-watchlist' }] },
        { kind: 'tabs', panels: [{ id: 'trade-alerts' }] },
        {},
        // The emptied column collapses to the ticket alone.
        { kind: 'tabs', panels: [{ id: 'trade-ticket' }] }
      ]
    })
  })

  it('leaves the layout alone when a lone panel is dropped on its own group', () => {
    expect(movePanel(trade, 'trade-watchlist', { group: 'trade-watchlist', edge: 'left' })).toBe(
      trade
    )
    expect(movePanel(trade, 'trade-watchlist', { group: 'trade-watchlist' })).toBe(trade)
  })
})
