import type { FitSplit } from '../../../shared/fit'
import type { LayoutNode, Panel, Split, TabGroup } from '../../../shared/layout'

export type Edge = 'left' | 'right' | 'top' | 'bottom'

export interface Drop {
  // Any panel in the target tab group.
  group: string
  // Split the target group on this side, or join its tabs before `before` (or at the end).
  edge?: Edge
  before?: string | null
}

export function nodeAt(node: LayoutNode, path: number[]): LayoutNode | undefined {
  let current: LayoutNode | undefined = node
  for (const i of path) current = current?.kind === 'split' ? current.children[i] : undefined
  return current
}

function mapGroups(
  node: LayoutNode,
  fn: (group: TabGroup) => LayoutNode | null
): LayoutNode | null {
  if (node.kind === 'tabs') return fn(node)
  const kept: Array<{ child: LayoutNode; size: number }> = []
  node.children.forEach((child, i) => {
    const next = mapGroups(child, fn)
    if (next) kept.push({ child: next, size: node.sizes[i] ?? 0 })
  })
  if (!kept.length) return null
  if (kept.length === 1) return kept[0].child
  const total = kept.reduce((sum, k) => sum + k.size, 0)
  const unchanged =
    kept.length === node.children.length && kept.every((k, i) => k.child === node.children[i])
  if (unchanged) return node
  return {
    ...node,
    children: kept.map((k) => k.child),
    sizes: kept.map((k) => (total > 0 ? k.size / total : 1 / kept.length))
  }
}

const holds = (group: TabGroup, id: string): boolean => group.panels.some((p) => p.id === id)

export function setActive(layout: LayoutNode, panelId: string): LayoutNode {
  return (
    mapGroups(layout, (g) => {
      const i = g.panels.findIndex((p) => p.id === panelId)
      return i < 0 || i === g.active ? g : { ...g, active: i }
    }) ?? layout
  )
}

export function setSizes(layout: LayoutNode, path: number[], sizes: number[]): LayoutNode {
  if (!path.length) {
    return layout.kind === 'split' && sizes.length === layout.sizes.length
      ? { ...layout, sizes }
      : layout
  }
  if (layout.kind !== 'split') return layout
  const [i, ...rest] = path
  const children = layout.children.slice()
  children[i] = setSizes(children[i], rest, sizes)
  return { ...layout, children }
}

// Writes the drawn proportions of a split back to the saved layout after children `i` and `i + 1`
// were resized. If fitting folded some of the split's children away, only that pair changes, so
// the folded children keep their saved share for when there is room again.
export function resizeSplit(
  saved: LayoutNode,
  drawn: FitSplit,
  sizes: number[],
  i: number
): LayoutNode {
  const split = nodeAt(saved, drawn.path)
  if (split?.kind !== 'split') return saved
  if (drawn.from.length === split.children.length) return setSizes(saved, drawn.path, sizes)
  const [a, b] = [drawn.from[i], drawn.from[i + 1]]
  const pair = split.sizes[a] + split.sizes[b]
  const next = split.sizes.slice()
  next[a] = (pair * sizes[i]) / (sizes[i] + sizes[i + 1])
  next[b] = pair - next[a]
  return setSizes(saved, drawn.path, next)
}

function withoutPanel(group: TabGroup, id: string): TabGroup | null {
  const i = group.panels.findIndex((p) => p.id === id)
  if (i < 0) return group
  const panels = group.panels.filter((p) => p.id !== id)
  if (!panels.length) return null
  const active =
    group.active > i || group.active === panels.length ? group.active - 1 : group.active
  return { ...group, panels, active: Math.max(0, active) }
}

function insertTab(group: TabGroup, panel: Panel, before: string | null | undefined): TabGroup {
  const at = before ? group.panels.findIndex((p) => p.id === before) : -1
  const panels = group.panels.slice()
  panels.splice(at < 0 ? panels.length : at, 0, panel)
  return { ...group, panels, active: panels.indexOf(panel) }
}

function splitGroup(node: LayoutNode, target: TabGroup, panel: Panel, edge: Edge): LayoutNode {
  const direction = edge === 'left' || edge === 'right' ? 'row' : 'column'
  const first = edge === 'left' || edge === 'top'
  const fresh: TabGroup = { kind: 'tabs', panels: [panel], active: 0 }

  if (node === target) {
    return {
      kind: 'split',
      direction,
      children: first ? [fresh, target] : [target, fresh],
      sizes: [0.5, 0.5]
    }
  }
  if (node.kind === 'tabs') return node

  const i = node.children.indexOf(target)
  if (i >= 0 && node.direction === direction) {
    // Same direction: the new group takes half of the target's share instead of nesting a split.
    const half = node.sizes[i] / 2
    const children = node.children.slice()
    const sizes = node.sizes.slice()
    children.splice(first ? i : i + 1, 0, fresh)
    sizes.splice(i, 1, half, half)
    return { ...node, children, sizes } satisfies Split
  }
  return { ...node, children: node.children.map((c) => splitGroup(c, target, panel, edge)) }
}

function findGroup(node: LayoutNode, panelId: string): TabGroup | undefined {
  if (node.kind === 'tabs') return holds(node, panelId) ? node : undefined
  for (const child of node.children) {
    const found = findGroup(child, panelId)
    if (found) return found
  }
  return undefined
}

// Moves a panel into another tab group, or beside it as a new group. Returns the layout unchanged
// when the move would do nothing, such as splitting a group with its only panel.
export function movePanel(layout: LayoutNode, panelId: string, drop: Drop): LayoutNode {
  const source = findGroup(layout, panelId)
  if (!source) return layout
  const index = source.panels.findIndex((p) => p.id === panelId)
  const panel = source.panels[index]
  const others = source.panels.filter((p) => p.id !== panelId)
  const anchor = drop.group === panelId ? others[0]?.id : drop.group
  if (!anchor) return layout
  const before = drop.before === panelId ? (source.panels[index + 1]?.id ?? null) : drop.before

  const removed = mapGroups(layout, (g) => withoutPanel(g, panelId))
  const target = removed && findGroup(removed, anchor)
  if (!removed || !target) return layout

  if (drop.edge) return splitGroup(removed, target, panel, drop.edge)
  return mapGroups(removed, (g) => (g === target ? insertTab(g, panel, before) : g)) ?? layout
}
