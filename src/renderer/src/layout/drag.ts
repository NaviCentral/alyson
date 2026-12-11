import type { Panel } from '../../../shared/layout'
import type { LayoutKey } from '../../../shared/state'
import type { Drop, Edge } from './tree'

export type GroupDrop = Omit<Drop, 'group'>

export interface DropTarget {
  layoutKey: LayoutKey
  holds(panelId: string): boolean
  canSplit(edge: Edge, panel: Panel): boolean
  drop(panel: Panel, drop: GroupDrop): void
}

const targets = new Map<Element, DropTarget>()

export function registerDropTarget(element: Element, target: DropTarget): () => void {
  targets.set(element, target)
  return () => targets.delete(element)
}

interface Rect {
  x: number
  y: number
  width: number
  height: number
}

interface Hit {
  target: DropTarget
  drop: GroupDrop
  rect: Rect
  caret: boolean
}

// Distance from a group's edge, as a share of its size, within which a drop splits the group.
const EDGE_ZONE = 0.3
const DRAG_THRESHOLD = 5

function half(r: DOMRect, edge: Edge): Rect {
  const w = r.width / 2
  const h = r.height / 2
  if (edge === 'left') return { x: r.left, y: r.top, width: w, height: r.height }
  if (edge === 'right') return { x: r.left + w, y: r.top, width: w, height: r.height }
  if (edge === 'top') return { x: r.left, y: r.top, width: r.width, height: h }
  return { x: r.left, y: r.top + h, width: r.width, height: h }
}

function hitTest(x: number, y: number, panel: Panel, layoutKey: LayoutKey): Hit | null {
  const under = document.elementFromPoint(x, y)
  const group = under?.closest('[data-drop-target]')
  const target = group && targets.get(group)
  if (!under || !group || !target || target.layoutKey !== layoutKey) return null
  const box = group.getBoundingClientRect()

  const head = under.closest('.panel-head')
  if (head) {
    const tabs = [...head.querySelectorAll<HTMLElement>('[data-panel-id]')]
    if (tabs.length === 1 && tabs[0].dataset.panelId === panel.id) return null
    const before = tabs.find((t) => {
      const r = t.getBoundingClientRect()
      return x < r.left + r.width / 2
    })
    const last = tabs.at(-1)?.getBoundingClientRect()
    const at = before ? before.getBoundingClientRect().left - 3 : (last?.right ?? box.left) + 3
    const strip = head.getBoundingClientRect()
    return {
      target,
      drop: { before: before?.dataset.panelId ?? null },
      rect: {
        x: at - 1.5,
        y: strip.top + strip.height * 0.22,
        width: 3,
        height: strip.height * 0.56
      },
      caret: true
    }
  }

  const rx = (x - box.left) / box.width
  const ry = (y - box.top) / box.height
  const edges: Array<[Edge, number]> = [
    ['left', rx],
    ['right', 1 - rx],
    ['top', ry],
    ['bottom', 1 - ry]
  ]
  const [edge, distance] = edges.reduce((a, b) => (b[1] < a[1] ? b : a))
  if (distance < EDGE_ZONE && target.canSplit(edge, panel)) {
    return { target, drop: { edge }, rect: half(box, edge), caret: false }
  }
  if (target.holds(panel.id)) return null
  return {
    target,
    drop: { before: null },
    rect: { x: box.left, y: box.top, width: box.width, height: box.height },
    caret: false
  }
}

function element(className: string, text?: string): HTMLElement {
  const el = document.createElement('div')
  el.className = className
  if (text) el.textContent = text
  document.body.append(el)
  return el
}

function place(overlay: HTMLElement, hit: Hit | null): void {
  overlay.classList.toggle('shown', !!hit)
  if (!hit) return
  overlay.classList.toggle('caret', hit.caret)
  overlay.style.transform = `translate(${hit.rect.x}px, ${hit.rect.y}px)`
  overlay.style.width = `${hit.rect.width}px`
  overlay.style.height = `${hit.rect.height}px`
}

// Starts tracking a press on a tab. Past a few pixels it becomes a drag: a ghost follows the
// pointer, the drop zone under it is outlined, and releasing moves the panel there.
export function startTabDrag(
  event: React.PointerEvent<HTMLElement>,
  panel: Panel,
  layoutKey: LayoutKey,
  title: string
): void {
  const handle = event.currentTarget
  const { pointerId } = event
  const origin = { x: event.clientX, y: event.clientY }
  let ghost: HTMLElement | null = null
  let overlay: HTMLElement | null = null
  let hit: Hit | null = null
  let done = false

  const move = (e: PointerEvent): void => {
    if (!ghost) {
      if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) < DRAG_THRESHOLD) return
      overlay = element('drop-overlay')
      ghost = element('tab-ghost', title)
      document.body.classList.add('dragging-tab')
    }
    ghost.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 12}px)`
    hit = hitTest(e.clientX, e.clientY, panel, layoutKey)
    place(overlay!, hit)
  }

  const finish = (commit: boolean): void => {
    if (done) return
    done = true
    handle.removeEventListener('pointermove', move)
    handle.removeEventListener('pointerup', up)
    handle.removeEventListener('pointercancel', cancel)
    handle.removeEventListener('lostpointercapture', cancel)
    window.removeEventListener('keydown', key, true)
    if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId)
    ghost?.remove()
    overlay?.remove()
    document.body.classList.remove('dragging-tab')
    if (commit && ghost && hit) hit.target.drop(panel, hit.drop)
  }
  const up = (): void => finish(true)
  const cancel = (): void => finish(false)
  const key = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return
    e.stopPropagation()
    finish(false)
  }

  handle.setPointerCapture(pointerId)
  handle.addEventListener('pointermove', move)
  handle.addEventListener('pointerup', up)
  handle.addEventListener('pointercancel', cancel)
  handle.addEventListener('lostpointercapture', cancel)
  window.addEventListener('keydown', key, true)
}
