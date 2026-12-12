import { describe, expect, it } from 'vitest'
import { DEFAULT_LAYOUTS } from './defaults'
import { fitLayout, panelsOf, type FitNode } from './fit'
import { PANEL_SPECS, type LayoutNode } from './layout'
import { TEXT_SCALE } from './state'

const EM = 14
const GAP = 12

const ids = (node: LayoutNode): string[] =>
  panelsOf(node)
    .map((p) => p.id)
    .sort()

// Every tab group drawn, with the size it gets.
function groups(
  node: FitNode,
  width: number,
  height: number,
  gap = GAP
): Array<{
  panels: string[]
  width: number
  height: number
}> {
  if (node.kind === 'tabs') return [{ panels: node.panels.map((p) => p.id), width, height }]
  const row = node.direction === 'row'
  const available = (row ? width : height) - gap * (node.children.length - 1)
  return node.children.flatMap((child, i) =>
    row
      ? groups(child, node.sizes[i] * available, height, gap)
      : groups(child, width, node.sizes[i] * available, gap)
  )
}

describe('fitLayout', () => {
  const trade = DEFAULT_LAYOUTS['trade:full']

  it('draws the saved layout unchanged when everything fits', () => {
    const fitted = fitLayout(trade, { width: 1880, height: 900 }, EM, GAP)
    expect(fitted).toMatchObject(trade)
  })

  it('keeps every panel exactly once and leaves the saved layout alone at any size', () => {
    const saved = JSON.stringify(trade)
    for (let width = 300; width <= 2600; width += 40) {
      for (const height of [400, 700, 1000]) {
        const fitted = fitLayout(trade, { width, height }, EM, GAP)
        expect(ids(fitted)).toEqual(ids(trade))
      }
    }
    expect(JSON.stringify(trade)).toBe(saved)
  })

  it('gives each drawn group at least its smallest size once folding is done', () => {
    for (const [width, height] of [
      [1880, 900],
      [1200, 900],
      [940, 900],
      [700, 600]
    ]) {
      const fitted = fitLayout(trade, { width, height }, EM, GAP)
      for (const group of groups(fitted, width, height)) {
        if (group.panels.length === panelsOf(trade).length) continue
        const types = panelsOf(fitted).filter((p) => group.panels.includes(p.id))
        for (const p of types) {
          expect(group.width).toBeGreaterThanOrEqual(PANEL_SPECS[p.type].minWidthEm * EM - 0.001)
          expect(group.height).toBeGreaterThanOrEqual(PANEL_SPECS[p.type].minHeightEm * EM - 0.001)
        }
      }
    }
  })

  it('folds the least important column into its neighbour first', () => {
    // Too narrow for three columns at their smallest: the watchlist (lowest of the three)
    // joins the positions tabs in the middle column, and the chart keeps its own group.
    const fitted = fitLayout(trade, { width: 900, height: 900 }, EM, GAP)
    expect(fitted.kind).toBe('split')
    const drawn = groups(fitted, 900, 900).map((g) => g.panels)
    expect(drawn).toContainEqual(['trade-chart', 'trade-chain'])
    expect(drawn).toContainEqual(['trade-positions', 'trade-orders', 'trade-watchlist'])
    expect(drawn).toContainEqual(['trade-ticket'])
  })

  it('folds sooner at a larger text size', () => {
    const box = { width: 1000, height: 900 }
    const normal = fitLayout(trade, box, EM * TEXT_SCALE.normal, GAP)
    const biggest = fitLayout(trade, box, EM * TEXT_SCALE.biggest, GAP)
    expect(groups(normal, box.width, box.height).length).toBeGreaterThan(
      groups(biggest, box.width, box.height).length
    )
  })

  it('takes room from roomier neighbours before folding anything', () => {
    const layout: LayoutNode = {
      kind: 'split',
      direction: 'row',
      sizes: [0.1, 0.9],
      children: [
        { kind: 'tabs', active: 0, panels: [{ id: 'w', type: 'watchlist' }] },
        { kind: 'tabs', active: 0, panels: [{ id: 'c', type: 'chart' }] }
      ]
    }
    const fitted = fitLayout(layout, { width: 1000, height: 600 }, EM, 0)
    expect(fitted.kind).toBe('split')
    if (fitted.kind !== 'split') return
    expect(fitted.sizes[0] * 1000).toBeCloseTo(PANEL_SPECS.watchlist.minWidthEm * EM)
    expect(fitted.sizes[0] + fitted.sizes[1]).toBeCloseTo(1)
    expect(fitted.from).toEqual([0, 1])
  })
})
