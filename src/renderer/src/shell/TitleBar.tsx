import './shell.css'

import { useEffect, useRef } from 'react'
import type { TradingSession } from '../../../shared/quotes'
import { MODULES, type WindowState } from '../../../shared/state'
import { describeLink, useBrokerStatus } from '../broker/status'
import { MODULE_LABELS } from '../settings/labels'
import { SettingsDialog } from '../settings/SettingsDialog'
import { currentWindowId, dispatch, useWindow } from '../store'
import { requestUi } from '../ui'
import {
  BellIcon,
  BrandMark,
  DetachIcon,
  DockIcon,
  ElsewhereIcon,
  EnterFullScreenIcon,
  GearIcon,
  LeaveFullScreenIcon,
  SingleViewIcon,
  SplitViewIcon
} from './icons'
import { useMarketClock } from './market'
import { keyText, primaryKey } from './shortcuts'
import { useWindowChrome } from './useWindowChrome'

const pill = (index: number, count: number): React.CSSProperties =>
  ({ '--index': index, '--count': count }) as React.CSSProperties

function ModuleSwitcher({ win }: { win: WindowState }): React.JSX.Element {
  const id = currentWindowId()
  return (
    <nav
      className="segmented modules"
      aria-label="Module"
      style={pill(MODULES.indexOf(win.activeModule), MODULES.length)}
    >
      <span className="segmented-pill" aria-hidden="true" />
      {MODULES.map((module, i) => {
        const here = win.modules.includes(module)
        const name = MODULE_LABELS[module]
        return (
          <button
            key={module}
            className={here ? (module === win.activeModule ? 'active' : '') : 'elsewhere'}
            aria-pressed={module === win.activeModule}
            title={
              here
                ? `${name} (${keyText(primaryKey(), String(i + 1))})`
                : `${name} is in its own window. Click to go to it.`
            }
            onClick={() => dispatch({ type: 'showModule', window: id, module })}
          >
            {name}
            {!here && <ElsewhereIcon />}
          </button>
        )
      })}
    </nav>
  )
}

function ViewToggle({ win }: { win: WindowState }): React.JSX.Element {
  const id = currentWindowId()
  const both = win.modules.length > 1
  const split = both && win.view === 'split'
  const disabledHint = 'Side by side needs both modules in this window'
  return (
    <nav
      className={`segmented views${both ? '' : ' disabled'}`}
      aria-label="View"
      style={pill(split ? 1 : 0, 2)}
    >
      <span className="segmented-pill" aria-hidden="true" />
      <button
        className={split ? '' : 'active'}
        aria-pressed={!split}
        aria-label="One module"
        title={both ? `One module (${keyText(primaryKey(), '\\')})` : disabledHint}
        disabled={!both}
        onClick={() => dispatch({ type: 'setView', window: id, view: 'single' })}
      >
        <SingleViewIcon />
      </button>
      <button
        className={split ? 'active' : ''}
        aria-pressed={split}
        aria-label="Side by side"
        title={both ? `Side by side (${keyText(primaryKey(), '\\')})` : disabledHint}
        disabled={!both}
        onClick={() => dispatch({ type: 'setView', window: id, view: 'split' })}
      >
        <SplitViewIcon />
      </button>
    </nav>
  )
}

const MARKET_LABELS: Record<TradingSession | 'closed', string> = {
  pre: 'Pre-market',
  regular: 'Market open',
  after: 'After hours',
  overnight: 'Overnight',
  closed: 'Market closed'
}

const LED: Record<TradingSession | 'closed', string> = {
  pre: 'extended',
  regular: 'open',
  after: 'extended',
  overnight: 'extended',
  closed: 'closed'
}

function MarketStatus(): React.JSX.Element {
  const { session, time } = useMarketClock()
  return (
    <div
      className="market"
      title={
        'US stock sessions, Eastern: overnight 8 p.m. to 4 a.m. from Sunday night to Friday\n' +
        'morning, pre-market 4:00 to 9:30, regular hours 9:30 to 4:00, after hours to 8 p.m.\n' +
        'Market holidays and early closes are not included yet.'
      }
    >
      <span className={`led ${LED[session ?? 'closed']}`} />
      <span>{MARKET_LABELS[session ?? 'closed']}</span>
      <span className="clock num">{time} ET</span>
    </div>
  )
}

function WindowButtons({ win }: { win: WindowState }): React.JSX.Element {
  const id = currentWindowId()
  const name = MODULE_LABELS[win.activeModule]
  const fullScreen = (on: boolean): void =>
    dispatch({ type: 'setFullScreen', window: id, fullScreen: on })

  return (
    <div className="icon-buttons">
      <button
        className="icon-button"
        aria-label="Alerts"
        aria-disabled="true"
        title="Alerts: none yet. The alert engine arrives with live data in phase 2."
      >
        <BellIcon />
      </button>
      {id === 'main' ? (
        <button
          className="icon-button"
          aria-label={`Detach ${name}`}
          title={
            win.modules.length > 1
              ? `Move ${name} into its own window`
              : 'The other module is already in its own window'
          }
          disabled={win.modules.length < 2}
          onClick={() => dispatch({ type: 'detachModule', module: win.activeModule })}
        >
          <DetachIcon />
        </button>
      ) : (
        <button
          className="icon-button"
          aria-label={`Dock ${name}`}
          title={`Put ${name} back in the main window`}
          onClick={() => dispatch({ type: 'dockModule', module: win.activeModule })}
        >
          <DockIcon />
        </button>
      )}
      <button
        className="icon-button"
        aria-label={win.fullScreen ? 'Leave full screen' : 'Full screen'}
        aria-pressed={win.fullScreen}
        title={win.fullScreen ? 'Leave full screen' : 'Full screen'}
        onClick={() => fullScreen(!win.fullScreen)}
      >
        {win.fullScreen ? <LeaveFullScreenIcon /> : <EnterFullScreenIcon />}
      </button>
      <button className="icon-button settings-button" onClick={() => requestUi('settings')}>
        <GearIcon />
        <span>Settings</span>
      </button>
    </div>
  )
}

// The broker connection at a glance; a click opens settings to connect or sign in again.
function AccountChip(): React.JSX.Element {
  const status = useBrokerStatus()
  const session = status?.session ?? { state: 'off' as const }
  const accounts = status?.accounts ?? []
  const label =
    session.state === 'connected'
      ? accounts.length === 1
        ? `${accounts[0].name} ••${accounts[0].suffix}`
        : `Tastytrade · ${accounts.length} accounts`
      : session.state === 'connecting'
        ? 'Connecting to Tastytrade'
        : session.state === 'retrying'
          ? 'Tastytrade: reconnecting'
          : session.state === 'rejected'
            ? 'Tastytrade: sign in again'
            : 'No broker connected'
  return (
    <button
      className="account"
      data-state={session.state}
      title={session.state === 'off' ? 'Connect a broker in Settings' : describeLink(session)}
      onClick={() => requestUi('settings')}
    >
      <span className="account-label">{label}</span>
    </button>
  )
}

export function TitleBar(): React.JSX.Element {
  const win = useWindow()
  const header = useRef<HTMLElement>(null)
  useWindowChrome(header, win.fullScreen)

  const id = currentWindowId()
  useEffect(() => {
    document.title = id === 'main' ? 'Alyson' : `Alyson · ${MODULE_LABELS[win.activeModule]}`
  }, [id, win.activeModule])

  return (
    <>
      <header className="titlebar" ref={header}>
        <div className="brand">
          <BrandMark />
          <span>Alyson</span>
        </div>
        <ModuleSwitcher win={win} />
        <ViewToggle win={win} />
        <div className="titlebar-spacer" />
        <MarketStatus />
        <AccountChip />
        <WindowButtons win={win} />
      </header>
      <SettingsDialog />
    </>
  )
}
