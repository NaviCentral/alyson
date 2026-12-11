import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { minSize, type FitTabs } from '../../../shared/fit'
import { PANEL_SPECS, type Panel } from '../../../shared/layout'
import type { LayoutKey, ModuleId } from '../../../shared/state'
import { PANELS, type PanelProps } from '../panels/registry'
import { currentWindowId, dispatch, useWindow } from '../store'
import { useLayout } from './context'
import { registerDropTarget, startTabDrag, type GroupDrop } from './drag'
import { focusPanel, useFocusedPanel } from './focus'
import { PanelSlots } from './PanelHeader'
import { movePanel, setActive, type Edge } from './tree'

interface MenuItem {
  label: string
  checked?: boolean
  disabled?: boolean
  run(): void
}

function PanelMenu({
  tabs,
  actions
}: {
  tabs: MenuItem[]
  actions: MenuItem[]
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent): void => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('keydown', key)
    }
  }, [open])

  const item = (entry: MenuItem): React.JSX.Element => (
    <button
      key={entry.label}
      role={entry.checked === undefined ? 'menuitem' : 'menuitemradio'}
      aria-checked={entry.checked}
      className={entry.checked ? 'checked' : undefined}
      disabled={entry.disabled}
      onClick={() => {
        setOpen(false)
        entry.run()
      }}
    >
      {entry.label}
    </button>
  )

  return (
    <div className="panel-menu" ref={root}>
      <button
        className="panel-menu-button"
        title="Panel menu"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="4.5" cy="10" r="1.4" />
          <circle cx="10" cy="10" r="1.4" />
          <circle cx="15.5" cy="10" r="1.4" />
        </svg>
      </button>
      {open && (
        <div className="menu" role="menu">
          {tabs.length > 1 && <div className="menu-group">{tabs.map(item)}</div>}
          <div className="menu-group">{actions.map(item)}</div>
          <p className="menu-hint">Drag a tab to another group, or to an edge to split it.</p>
        </div>
      )}
    </div>
  )
}

const FOLDED_HINT = 'Folded in here to fit. It returns to its own place when there is room.'

function TabStrip({
  node,
  shownIndex,
  layoutKey,
  select
}: {
  node: FitTabs
  shownIndex: number
  layoutKey: LayoutKey
  select(panel: Panel): void
}): React.JSX.Element {
  const strip = useRef<HTMLDivElement>(null)
  const [fade, setFade] = useState('')

  // Tabs never shrink; when they overflow, the strip scrolls and fades at the hidden side.
  useLayoutEffect(() => {
    const el = strip.current!
    const update = (): void => {
      const left = el.scrollLeft > 1
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
      setFade(`${left ? ' fade-left' : ''}${right ? ' fade-right' : ''}`)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    for (const tab of el.children) observer.observe(tab)
    el.addEventListener('scroll', update, { passive: true })
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', update)
    }
  }, [node.panels])

  useLayoutEffect(() => {
    const el = strip.current!
    const tab = el.children[shownIndex] as HTMLElement | undefined
    if (!tab) return
    const right = tab.offsetLeft + tab.offsetWidth
    if (tab.offsetLeft < el.scrollLeft) el.scrollLeft = tab.offsetLeft
    else if (right > el.scrollLeft + el.clientWidth) el.scrollLeft = right - el.clientWidth
  }, [shownIndex, node.panels])

  return (
    <div
      ref={strip}
      className={`panel-tabs${node.panels.length === 1 ? ' single' : ''}${fade}`}
      role="tablist"
      onWheel={(e) => {
        if (!e.deltaX) strip.current!.scrollLeft += e.deltaY
      }}
    >
      {node.panels.map((panel, i) => {
        const title = PANEL_SPECS[panel.type].title
        const folded = i >= node.own
        return (
          <button
            key={panel.id}
            className={`tab${i === shownIndex ? ' active' : ''}${folded ? ' folded' : ''}`}
            role="tab"
            aria-selected={i === shownIndex}
            data-panel-id={panel.id}
            title={folded ? FOLDED_HINT : undefined}
            onPointerDown={(e) => {
              if (e.button !== 0) return
              select(panel)
              startTabDrag(e, panel, layoutKey, title)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') select(panel)
            }}
          >
            {title}
            {folded && (
              <svg className="fold-mark" viewBox="0 0 12 12" aria-label="folded in to fit">
                <rect x="1.5" y="4" width="6.5" height="6.5" rx="1.2" />
                <path d="M4 2h5.3a.7.7 0 0 1 .7.7V8" />
              </svg>
            )}
          </button>
        )
      })}
    </div>
  )
}

// A group re-renders on every frame of a window resize; its panel only when the panel changes.
const PanelContent = memo(function PanelContent({
  panel,
  layoutKey
}: PanelProps): React.JSX.Element {
  const Component = PANELS[panel.type]
  return <Component panel={panel} layoutKey={layoutKey} />
})

export function TabGroupView({ node }: { node: FitTabs }): React.JSX.Element {
  const { layoutKey, saved, emPx, gap, commit } = useLayout()
  const win = useWindow()
  const focusKey = useFocusedPanel()
  const section = useRef<HTMLElement>(null)
  const [sub, setSub] = useState<HTMLElement | null>(null)
  const [actions, setActions] = useState<HTMLElement | null>(null)
  // In a group holding folded-in panels, the tab picked here wins over the saved choice, which
  // belongs to whichever saved group the panel comes from.
  const [picked, setPicked] = useState<string | null>(null)

  const pickedIndex = picked ? node.panels.findIndex((p) => p.id === picked) : -1
  const shownIndex =
    node.panels.length > node.own && pickedIndex >= 0
      ? pickedIndex
      : Math.min(node.active, node.panels.length - 1)
  const shown = node.panels[shownIndex]
  const anchor = node.panels[0].id
  const module = layoutKey.split(':')[0] as ModuleId

  const focus = (panel: Panel): void => {
    focusPanel({ key: layoutKey, panelId: panel.id }, panel)
    if (win.view === 'split' && win.activeModule !== module) {
      dispatch({ type: 'showModule', window: currentWindowId(), module })
    }
  }
  // Tabs focus the panel they select; the shown panel may not have caught up with that yet.
  const focusShown = (e: React.SyntheticEvent): void => {
    if (!(e.target as Element).closest('.panel-tabs')) focus(shown)
  }

  const select = (panel: Panel): void => {
    setPicked(panel.id)
    focus(panel)
    commit(setActive(saved, panel.id))
  }

  const move = (panel: Panel, drop: GroupDrop): void => {
    commit(movePanel(saved, panel.id, { group: anchor, ...drop }))
    setPicked(panel.id)
    focus(panel)
  }

  // Drop handling reads the latest props through a ref, so the target is registered once.
  const latest = useRef({ node, move, emPx, gap })
  useEffect(() => {
    latest.current = { node, move, emPx, gap }
  })
  useEffect(() => {
    const el = section.current!
    return registerDropTarget(el, {
      layoutKey,
      holds: (id) => latest.current.node.panels.some((p) => p.id === id),
      canSplit: (edge, panel) => {
        const { node, emPx, gap } = latest.current
        const rest = node.panels.filter((p) => p.id !== panel.id)
        if (!rest.length) return false
        const along = edge === 'left' || edge === 'right' ? 'width' : 'height'
        const room = (el.getBoundingClientRect()[along] - gap) / 2
        const need = (panels: Panel[]): number =>
          minSize({ kind: 'tabs', panels, active: 0 }, emPx, gap)[along]
        return room >= Math.max(need([panel]), need(rest))
      },
      drop: (panel, drop) => latest.current.move(panel, drop)
    })
  }, [layoutKey])

  const split = (edge: Edge): void => commit(movePanel(saved, shown.id, { group: anchor, edge }))
  const single = node.panels.length === 1
  const focused = focusKey === `${layoutKey}/${shown.id}`
  const slots = useMemo(() => ({ sub, actions }), [sub, actions])

  return (
    <section
      ref={section}
      className={`panel${focused ? ' focused' : ''}`}
      data-drop-target=""
      onPointerDownCapture={focusShown}
      onFocusCapture={focusShown}
    >
      <header className="panel-head">
        <TabStrip node={node} shownIndex={shownIndex} layoutKey={layoutKey} select={select} />
        <span className="panel-sub" ref={setSub} />
        <span className="panel-actions" ref={setActions} />
        <PanelMenu
          tabs={node.panels.map((panel, i) => ({
            label: PANEL_SPECS[panel.type].title,
            checked: i === shownIndex,
            run: () => select(panel)
          }))}
          actions={[
            { label: 'Split to the right', disabled: single, run: () => split('right') },
            { label: 'Split downwards', disabled: single, run: () => split('bottom') }
          ]}
        />
      </header>
      <div className="panel-body" role="tabpanel">
        <PanelSlots slots={slots}>
          <PanelContent key={shown.id} panel={shown} layoutKey={layoutKey} />
        </PanelSlots>
      </div>
    </section>
  )
}
