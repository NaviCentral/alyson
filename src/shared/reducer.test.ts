import { describe, expect, it } from 'vitest'
import { DEFAULT_STATE, MAIN_WINDOW } from './defaults'
import type { LayoutNode, TabGroup } from './layout'
import { reduce } from './reducer'
import type { AppState, LayoutKey } from './state'

const group = (...ids: string[]): TabGroup => ({
  kind: 'tabs',
  panels: ids.map((id) => ({ id, type: id.split('-')[1] as TabGroup['panels'][number]['type'] })),
  active: 0
})

// Trade as Phase 1 saved it, before the chain panel existed.
const PHASE_1: LayoutNode = {
  kind: 'split',
  direction: 'row',
  sizes: [0.2, 0.8],
  children: [
    group('trade-watchlist'),
    {
      kind: 'split',
      direction: 'column',
      sizes: [0.7, 0.3],
      children: [group('trade-chart'), group('trade-positions', 'trade-orders')]
    }
  ]
}

const withLayout = (key: LayoutKey, layout: LayoutNode, state = DEFAULT_STATE): AppState => ({
  ...state,
  layouts: { ...state.layouts, [key]: layout }
})

const showChain = (state: AppState): AppState =>
  reduce(state, { type: 'showPanel', window: 'main', panel: 'chain' })

const groupWith = (layout: LayoutNode | undefined, id: string): TabGroup => {
  const find = (node: LayoutNode): TabGroup | undefined =>
    node.kind === 'tabs'
      ? node.panels.some((p) => p.id === id)
        ? node
        : undefined
      : node.children.map(find).find(Boolean)
  return find(layout!)!
}

describe('showPanel', () => {
  it('brings an existing chain tab to the front', () => {
    const next = showChain(DEFAULT_STATE)
    const chartGroup = groupWith(next.layouts['trade:full'], 'trade-chain')
    expect(chartGroup.panels[chartGroup.active].type).toBe('chain')
    expect(next.layouts['trade:split']).toBe(DEFAULT_STATE.layouts['trade:split'])
  })

  it('changes nothing when the chain is already in front', () => {
    const once = showChain(DEFAULT_STATE)
    expect(showChain(once)).toBe(once)
  })

  it("adds a chain to the chart's tab group of a layout without one", () => {
    const next = showChain(withLayout('trade:full', PHASE_1))
    const chartGroup = groupWith(next.layouts['trade:full'], 'trade-chart')
    expect(chartGroup.panels.map((p) => [p.id, p.type])).toEqual([
      ['trade-chart', 'chart'],
      ['trade-chain', 'chain']
    ])
    expect(chartGroup.active).toBe(1)
    expect(groupWith(next.layouts['trade:full'], 'trade-watchlist')).toEqual(
      group('trade-watchlist')
    )
  })

  it('adds it to the first group when there is no chart', () => {
    const next = showChain(
      withLayout('trade:full', {
        kind: 'split',
        direction: 'row',
        sizes: [0.5, 0.5],
        children: [group('trade-watchlist'), group('trade-positions')]
      })
    )
    const first = groupWith(next.layouts['trade:full'], 'trade-watchlist')
    expect(first.panels.map((p) => p.type)).toEqual(['watchlist', 'chain'])
    expect(first.active).toBe(1)
  })

  it('works on the side-by-side layout of the active module', () => {
    const split = withLayout('trade:split', PHASE_1, {
      ...DEFAULT_STATE,
      windows: { main: { ...MAIN_WINDOW, view: 'split' } }
    })
    const next = showChain(split)
    const chartGroup = groupWith(next.layouts['trade:split'], 'trade-chart')
    expect(chartGroup.panels[chartGroup.active].type).toBe('chain')
    expect(next.layouts['trade:full']).toBe(split.layouts['trade:full'])
  })

  it('works on the module shown, and gives the panel an id of its own', () => {
    const study = withLayout('study:full', group('study-chart', 'study-chain'), {
      ...DEFAULT_STATE,
      windows: { main: { ...MAIN_WINDOW, activeModule: 'study' } }
    })
    const relabelled: LayoutNode = {
      ...group('study-chart'),
      panels: [
        { id: 'study-chart', type: 'chart' },
        { id: 'study-chain', type: 'news' }
      ]
    }
    const next = showChain(withLayout('study:full', relabelled, study))
    const ids = groupWith(next.layouts['study:full'], 'study-chart').panels.map((p) => p.id)
    expect(ids).toEqual(['study-chart', 'study-chain', 'study-chain-2'])
    expect(next.layouts['trade:full']).toBe(DEFAULT_STATE.layouts['trade:full'])
  })

  it('ignores a window that does not exist', () => {
    const next = reduce(DEFAULT_STATE, {
      type: 'showPanel',
      window: 'detached:study',
      panel: 'chain'
    })
    expect(next).toBe(DEFAULT_STATE)
  })
})
