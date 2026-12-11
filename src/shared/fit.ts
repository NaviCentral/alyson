import { PANEL_SPECS, type LayoutNode, type Panel, type Split, type TabGroup } from './layout'

export interface Box {
  width: number
  height: number
}

// A fitted layout is still a LayoutNode, so it renders like one. Each node also records where it
// came from in the saved layout, so edits made on screen can be written back to the saved layout.
export interface FitTabs extends TabGroup {
  // Path of the saved tab group these tabs belong to (child indexes from the root).
  path: number[]
  // The first `own` panels are the saved group's; the rest were folded in to fit.
  own: number
}

export interface FitSplit extends Omit<Split, 'children'> {
  children: FitNode[]
  path: number[]
  // The saved child index of each child shown; folded children are missing.
  from: number[]
}

export type FitNode = FitTabs | FitSplit

export function panelsOf(node: LayoutNode): Panel[] {
  return node.kind === 'tabs' ? node.panels : node.children.flatMap(panelsOf)
}

const priorityOf = (node: LayoutNode): number =>
  Math.max(...panelsOf(node).map((p) => PANEL_SPECS[p.type].priority))

// Smallest size a node can be drawn at. A tab group must have room for whichever tab is shown.
export function minSize(node: LayoutNode, emPx: number, gap: number): Box {
  if (node.kind === 'tabs') {
    const specs = node.panels.map((p) => PANEL_SPECS[p.type])
    return {
      width: Math.max(0, ...specs.map((s) => s.minWidthEm * emPx)),
      height: Math.max(0, ...specs.map((s) => s.minHeightEm * emPx))
    }
  }
  const mins = node.children.map((c) => minSize(c, emPx, gap))
  const along = node.direction === 'row' ? 'width' : 'height'
  const across = node.direction === 'row' ? 'height' : 'width'
  const total = mins.reduce((sum, m) => sum + m[along], 0) + gap * (node.children.length - 1)
  const widest = Math.max(0, ...mins.map((m) => m[across]))
  return along === 'width' ? { width: total, height: widest } : { width: widest, height: total }
}

// Fractions of `available` in proportion to `sizes`, except that no share drops below its
// minimum length. The caller guarantees the minimums fit.
export function distribute(sizes: number[], mins: number[], available: number): number[] {
  const lengths = new Array<number>(sizes.length)
  const pinned = new Set<number>()
  for (;;) {
    const free = sizes.map((_, i) => i).filter((i) => !pinned.has(i))
    const room = available - [...pinned].reduce((sum, i) => sum + mins[i], 0)
    const share = free.reduce((sum, i) => sum + sizes[i], 0)
    for (const i of free) lengths[i] = share > 0 ? (sizes[i] / share) * room : room / free.length
    const short = free.filter((i) => lengths[i] < mins[i])
    if (!short.length) break
    for (const i of short) {
      pinned.add(i)
      lengths[i] = mins[i]
    }
  }
  const total = sizes.reduce((a, b) => a + b, 0)
  if (!pinned.size && total > 0)
    return Math.abs(total - 1) < 1e-9 ? sizes : sizes.map((s) => s / total)
  return lengths.map((l) => l / available)
}

function annotate(node: LayoutNode, path: number[]): FitNode {
  if (node.kind === 'tabs') return { ...node, path, own: node.panels.length }
  return {
    ...node,
    path,
    from: node.children.map((_, i) => i),
    children: node.children.map((child, i) => annotate(child, [...path, i]))
  }
}

// Folded panels join the target's least important tab group, so the most important panels keep
// their own space.
function foldInto(target: FitNode, panels: Panel[]): FitNode {
  if (target.kind === 'tabs') return { ...target, panels: [...target.panels, ...panels] }
  let host = 0
  target.children.forEach((child, i) => {
    if (priorityOf(child) <= priorityOf(target.children[host])) host = i
  })
  return {
    ...target,
    children: target.children.map((child, i) => (i === host ? foldInto(child, panels) : child))
  }
}

interface Entry {
  node: FitNode
  size: number
  from: number
}

function fitNode(node: FitNode, box: Box, emPx: number, gap: number): FitNode {
  if (node.kind === 'tabs') return node
  const along = node.direction === 'row' ? 'width' : 'height'
  let entries: Entry[] = node.children.map((child, i) => ({
    node: child,
    size: node.sizes[i] ?? 0,
    from: node.from[i]
  }))

  for (;;) {
    if (entries.length === 1) return fitNode(entries[0].node, box, emPx, gap)
    const available = box[along] - gap * (entries.length - 1)
    const mins = entries.map((e) => minSize(e.node, emPx, gap)[along])
    if (mins.reduce((a, b) => a + b, 0) <= available) {
      const sizes = distribute(
        entries.map((e) => e.size),
        mins,
        available
      )
      return {
        ...node,
        from: entries.map((e) => e.from),
        sizes,
        children: entries.map((e, i) =>
          fitNode(
            e.node,
            along === 'width'
              ? { width: sizes[i] * available, height: box.height }
              : { width: box.width, height: sizes[i] * available },
            emPx,
            gap
          )
        )
      }
    }

    let victim = entries.length - 1
    entries.forEach((e, i) => {
      if (priorityOf(e.node) < priorityOf(entries[victim].node)) victim = i
    })
    const neighbour = victim > 0 ? victim - 1 : victim + 1
    entries = entries.map((e, i) =>
      i === neighbour
        ? {
            ...e,
            node: foldInto(e.node, panelsOf(entries[victim].node)),
            size: e.size + entries[victim].size
          }
        : e
    )
    entries.splice(victim, 1)
  }
}

// The layout to draw in `box`, given the root font size in pixels and the gap between panels.
// Where a split cannot give every child its smallest size, its least important child folds into
// a neighbour's tabs, repeatedly, until the rest fit. The saved layout is never changed, so more
// room brings the folded panels back.
export function fitLayout(layout: LayoutNode, box: Box, emPx: number, gap = 0): FitNode {
  return fitNode(annotate(layout, []), box, emPx, gap)
}
