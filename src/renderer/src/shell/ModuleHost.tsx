import { useRef, useState } from 'react'
import type { LayoutKey, ModuleId, WindowState } from '../../../shared/state'
import { LayoutView } from '../layout/LayoutView'
import { MODULE_LABELS } from '../settings/labels'
import { currentWindowId, dispatch, useWindow } from '../store'
import { useShellShortcuts } from './shortcuts'

// The reducer's limits, so a drag shows exactly what will be kept.
const clampRatio = (ratio: number): number => Math.min(0.8, Math.max(0.2, ratio))

function ModulePane({ module, active }: { module: ModuleId; active: boolean }): React.JSX.Element {
  const layoutKey: LayoutKey = `${module}:split`
  // Working in a pane makes it the module that commands and shortcuts act on.
  const activate = active
    ? undefined
    : () => dispatch({ type: 'showModule', window: currentWindowId(), module })
  return (
    <section
      className={`module-pane${active ? ' active' : ''}`}
      aria-label={MODULE_LABELS[module]}
      onPointerDownCapture={activate}
      onFocusCapture={activate}
    >
      <header className="module-pane-head">
        <span className="module-pane-mark" aria-hidden="true" />
        {MODULE_LABELS[module]}
      </header>
      <LayoutView layoutKey={layoutKey} />
    </section>
  )
}

function SideBySide({ win }: { win: WindowState }): React.JSX.Element {
  const container = useRef<HTMLDivElement>(null)
  const live = useRef(win.splitRatio)
  const frame = useRef(0)
  const [dragging, setDragging] = useState(false)
  const [first, second] = win.modules

  const commit = (ratio: number): void =>
    dispatch({ type: 'setSplitRatio', window: currentWindowId(), ratio: clampRatio(ratio) })

  // While dragging the ratio is written straight to the style, so only layout runs per frame;
  // the store hears about it once, on release.
  const onPointerMove = (event: React.PointerEvent): void => {
    if (!dragging || !container.current) return
    const box = container.current.getBoundingClientRect()
    live.current = clampRatio((event.clientX - box.left) / box.width)
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() =>
      container.current?.style.setProperty('--split', String(live.current))
    )
  }

  const endDrag = (): void => {
    if (!dragging) return
    setDragging(false)
    commit(live.current)
  }

  const onKeyDown = (event: React.KeyboardEvent): void => {
    const steps: Record<string, number> = {
      ArrowLeft: win.splitRatio - 0.05,
      ArrowRight: win.splitRatio + 0.05,
      Home: 0.2,
      End: 0.8,
      Enter: 0.5
    }
    if (!(event.key in steps)) return
    event.preventDefault()
    commit(steps[event.key])
  }

  return (
    <div
      ref={container}
      className={`module-split${dragging ? ' dragging' : ''}`}
      style={{ '--split': win.splitRatio } as React.CSSProperties}
    >
      <ModulePane module={first} active={win.activeModule === first} />
      <div
        className="split-divider"
        role="separator"
        aria-orientation="vertical"
        aria-label={`Share between ${MODULE_LABELS[first]} and ${MODULE_LABELS[second]}`}
        aria-valuemin={20}
        aria-valuemax={80}
        aria-valuenow={Math.round(win.splitRatio * 100)}
        tabIndex={0}
        title="Drag to resize. Double-click for an even split."
        onPointerDown={(event) => {
          if (event.button !== 0) return
          event.currentTarget.setPointerCapture(event.pointerId)
          live.current = win.splitRatio
          setDragging(true)
        }}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={() => commit(0.5)}
        onKeyDown={onKeyDown}
      >
        <span className="split-grip" />
      </div>
      <ModulePane module={second} active={win.activeModule === second} />
    </div>
  )
}

export function ModuleHost(): React.JSX.Element {
  const win = useWindow()
  useShellShortcuts(win)
  if (win.view === 'split' && win.modules.length > 1) return <SideBySide win={win} />
  const layoutKey: LayoutKey = `${win.activeModule}:full`
  return <LayoutView key={layoutKey} layoutKey={layoutKey} />
}
