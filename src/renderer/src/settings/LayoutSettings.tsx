import { useEffect, useState } from 'react'
import { DEFAULT_LAYOUTS } from '../../../shared/defaults'
import { MODULES, type ModuleId } from '../../../shared/state'
import { currentWindowId, dispatch, useWindow } from '../store'
import { MODULE_LABELS } from './labels'

function Switch(props: {
  on: boolean
  label: string
  onChange(on: boolean): void
}): React.JSX.Element {
  return (
    <button
      role="switch"
      aria-checked={props.on}
      aria-label={props.label}
      className={`switch${props.on ? ' on' : ''}`}
      onClick={() => props.onChange(!props.on)}
    >
      <span className="switch-knob" />
    </button>
  )
}

type ViewChoice = ModuleId | 'split'

function ViewChooser(): React.JSX.Element {
  const win = useWindow()
  const id = currentWindowId()
  const elsewhere = MODULES.filter((m) => !win.modules.includes(m))
  const current: ViewChoice = win.view === 'split' && !elsewhere.length ? 'split' : win.activeModule
  const choices: ViewChoice[] = elsewhere.length ? win.modules : [...MODULES, 'split']

  const choose = (choice: ViewChoice): void => {
    if (choice === 'split') return dispatch({ type: 'setView', window: id, view: 'split' })
    dispatch({ type: 'showModule', window: id, module: choice })
    dispatch({ type: 'setView', window: id, view: 'single' })
  }

  return (
    <div className="setting-row">
      <div className="setting-label">
        <strong>View</strong>
        <span>What this window shows</span>
      </div>
      <div
        className="segmented"
        role="radiogroup"
        aria-label="View"
        style={
          { '--index': choices.indexOf(current), '--count': choices.length } as React.CSSProperties
        }
      >
        <span className="segmented-pill" aria-hidden="true" />
        {choices.map((choice) => (
          <button
            key={choice}
            role="radio"
            aria-checked={choice === current}
            className={choice === current ? 'active' : ''}
            onClick={() => choose(choice)}
          >
            {choice === 'split' ? 'Side by side' : `${MODULE_LABELS[choice]} only`}
          </button>
        ))}
      </div>
      {elsewhere.map((module) => (
        <p key={module} className="setting-note wide">
          {MODULE_LABELS[module]} is in its own window.{' '}
          <button className="link-button" onClick={() => dispatch({ type: 'dockModule', module })}>
            Put it back here
          </button>
        </p>
      ))}
    </div>
  )
}

function ResetLayouts({ module }: { module: ModuleId }): React.JSX.Element {
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    if (!confirming) return
    const timer = setTimeout(() => setConfirming(false), 4000)
    return () => clearTimeout(timer)
  }, [confirming])

  const reset = (): void => {
    for (const fit of ['full', 'split'] as const) {
      const key = `${module}:${fit}` as const
      dispatch({ type: 'setLayout', key, layout: DEFAULT_LAYOUTS[key] })
    }
    setConfirming(false)
  }

  const name = MODULE_LABELS[module]
  return (
    <div className="setting-row">
      <div className="setting-label">
        <strong>Reset {name} layouts</strong>
        <span>
          Puts back the default panels for {name}, both full window and side by side, on this screen
          arrangement
        </span>
      </div>
      <button
        className={`setting-button${confirming ? ' danger' : ''}`}
        onClick={confirming ? reset : () => setConfirming(true)}
      >
        {confirming ? 'Click again to reset' : 'Reset…'}
      </button>
    </div>
  )
}

export function LayoutSettings(): React.JSX.Element {
  const win = useWindow()
  const id = currentWindowId()
  const name = MODULE_LABELS[win.activeModule]

  return (
    <>
      <fieldset className="setting">
        <legend>This window</legend>
        <ViewChooser />
        <div className="setting-row">
          <div className="setting-label">
            <strong>Own window</strong>
            <span>
              {id !== 'main'
                ? `${name} is in its own window; put it back in the main window`
                : win.modules.length > 1
                  ? `Move ${name} into a window of its own, for example on a second screen`
                  : 'The other module already has its own window'}
            </span>
          </div>
          {id === 'main' ? (
            <button
              className="setting-button"
              disabled={win.modules.length < 2}
              onClick={() => dispatch({ type: 'detachModule', module: win.activeModule })}
            >
              Detach {name}
            </button>
          ) : (
            <button
              className="setting-button"
              onClick={() => dispatch({ type: 'dockModule', module: win.activeModule })}
            >
              Dock {name}
            </button>
          )}
        </div>
        <div className="setting-row">
          <div className="setting-label">
            <strong>Full screen</strong>
            <span>Every control stays in the title bar</span>
          </div>
          <Switch
            on={win.fullScreen}
            label="Full screen"
            onChange={(on) => dispatch({ type: 'setFullScreen', window: id, fullScreen: on })}
          />
        </div>
        <div className="setting-row">
          <div className="setting-label">
            <strong>Command bar</strong>
            <span>Ctrl+` shows or hides it from anywhere</span>
          </div>
          <Switch
            on={win.commandBar}
            label="Command bar"
            onChange={(visible) => dispatch({ type: 'setCommandBar', window: id, visible })}
          />
        </div>
      </fieldset>

      <fieldset className="setting">
        <legend>Panels</legend>
        <ResetLayouts key={win.activeModule} module={win.activeModule} />
      </fieldset>
    </>
  )
}
