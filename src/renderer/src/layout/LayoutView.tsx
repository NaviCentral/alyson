import './layout.css'

import { Fragment, memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { fitLayout, minSize, type FitNode, type FitSplit } from '../../../shared/fit'
import type { LayoutNode } from '../../../shared/layout'
import type { LayoutKey } from '../../../shared/state'
import { dispatch, useAppState } from '../store'
import { LayoutContext, useLayout, type LayoutContextValue } from './context'
import { TabGroupView } from './TabGroupView'
import { resizeSplit } from './tree'

interface Metrics {
  width: number
  height: number
  em: number
  gap: number
}

// The workspace size, and the root font size and panel gap in pixels. The probes are observed
// too, so a text-size change refits the layout just as a window resize does.
function useMetrics(root: React.RefObject<HTMLElement | null>): Metrics | null {
  const [metrics, setMetrics] = useState<Metrics | null>(null)
  useLayoutEffect(() => {
    const el = root.current!
    const em = el.querySelector('.layout-probe.em')!
    const gap = el.querySelector('.layout-probe.gap')!
    const read = (): void => {
      const next = {
        width: el.clientWidth,
        height: el.clientHeight,
        em: em.getBoundingClientRect().width,
        gap: gap.getBoundingClientRect().width
      }
      setMetrics((m) =>
        m &&
        m.width === next.width &&
        m.height === next.height &&
        m.em === next.em &&
        m.gap === next.gap
          ? m
          : next
      )
    }
    read()
    const observer = new ResizeObserver(read)
    for (const target of [el, em, gap]) observer.observe(target)
    return () => observer.disconnect()
  }, [root])
  return metrics
}

const nodeKey = (node: FitNode): string => `${node.kind}:${node.path.join('.')}`

const STEP = 0.02

function SplitView({ node }: { node: FitSplit }): React.JSX.Element {
  const { saved, emPx, gap, commit } = useLayout()
  const cells = useRef<Array<HTMLDivElement | null>>([])
  // Sizes while a divider is dragged; dropped once the layout they were dragged from is replaced.
  const [live, setLive] = useState<{ from: FitSplit; sizes: number[] } | null>(null)
  const [dragging, setDragging] = useState<number | null>(null)
  const sizes = live?.from === node ? live.sizes : node.sizes
  const row = node.direction === 'row'
  const axis = row ? 'width' : 'height'

  const measure = (): { lengths: number[]; mins: number[]; total: number } => {
    const lengths = node.children.map(
      (_, i) => cells.current[i]?.getBoundingClientRect()[axis] ?? 0
    )
    const mins = node.children.map((c) => minSize(c, emPx, gap)[axis])
    return { lengths, mins, total: lengths.reduce((a, b) => a + b, 0) }
  }

  // Moves divider `i` (between children i and i + 1) by `delta` pixels, never below a minimum.
  const resized = (i: number, delta: number, m: ReturnType<typeof measure>): number[] => {
    const pair = m.lengths[i] + m.lengths[i + 1]
    const a = Math.min(Math.max(m.lengths[i] + delta, m.mins[i]), pair - m.mins[i + 1])
    return m.lengths.map((l, j) => (j === i ? a : j === i + 1 ? pair - a : l) / m.total)
  }

  const startDrag = (i: number) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    const handle = e.currentTarget
    const origin = row ? e.clientX : e.clientY
    const m = measure()
    let next: number[] | null = null
    handle.setPointerCapture(e.pointerId)
    setDragging(i)
    document.body.classList.add(row ? 'resizing-row' : 'resizing-column')

    const move = (ev: PointerEvent): void => {
      next = resized(i, (row ? ev.clientX : ev.clientY) - origin, m)
      setLive({ from: node, sizes: next })
    }
    const end = (): void => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', end)
      handle.removeEventListener('lostpointercapture', end)
      document.body.classList.remove('resizing-row', 'resizing-column')
      setDragging(null)
      if (next) commit(resizeSplit(saved, node, next, i))
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', end)
    handle.addEventListener('lostpointercapture', end)
  }

  const nudge = (i: number) => (e: React.KeyboardEvent) => {
    const keys = row ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']
    const dir = keys.indexOf(e.key)
    if (dir < 0) return
    e.preventDefault()
    const m = measure()
    commit(resizeSplit(saved, node, resized(i, (dir ? 1 : -1) * STEP * m.total, m), i))
  }

  return (
    <div className={`split ${node.direction}`}>
      {node.children.map((child, i) => (
        <Fragment key={nodeKey(child)}>
          {i > 0 && (
            <div
              className={`divider${dragging === i - 1 ? ' dragging' : ''}`}
              role="separator"
              aria-orientation={row ? 'vertical' : 'horizontal'}
              aria-valuenow={Math.round(sizes[i - 1] * 100)}
              tabIndex={0}
              onPointerDown={startDrag(i - 1)}
              onKeyDown={nudge(i - 1)}
            />
          )}
          <div
            className="split-cell"
            ref={(el) => {
              cells.current[i] = el
            }}
            style={{ flexGrow: sizes[i] }}
          >
            <NodeView node={child} />
          </div>
        </Fragment>
      ))}
    </div>
  )
}

// Memoised so that dragging a divider re-renders only the split being resized.
const NodeView = memo(function NodeView({ node }: { node: FitNode }): React.JSX.Element {
  return node.kind === 'tabs' ? <TabGroupView node={node} /> : <SplitView node={node} />
})

export function LayoutView({ layoutKey }: { layoutKey: LayoutKey }): React.JSX.Element {
  const saved = useAppState((s) => s.layouts[layoutKey])
  const root = useRef<HTMLElement>(null)
  const metrics = useMetrics(root)

  const fitted = useMemo(
    () => saved && metrics && fitLayout(saved, metrics, metrics.em, metrics.gap),
    [saved, metrics]
  )
  const context = useMemo<LayoutContextValue | null>(
    () =>
      saved && metrics
        ? {
            layoutKey,
            saved,
            emPx: metrics.em,
            gap: metrics.gap,
            commit: (next: LayoutNode) => {
              if (next !== saved) dispatch({ type: 'setLayout', key: layoutKey, layout: next })
            }
          }
        : null,
    [layoutKey, saved, metrics]
  )

  return (
    <main className="workspace" ref={root}>
      <span className="layout-probe em" />
      <span className="layout-probe gap" />
      {fitted && context && (
        <LayoutContext value={context}>
          <div className="layout-root">
            <NodeView node={fitted} />
          </div>
        </LayoutContext>
      )}
    </main>
  )
}
