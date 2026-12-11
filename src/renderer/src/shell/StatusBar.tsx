import { TEXT_SCALE } from '../../../shared/state'
import { TEXT_SIZE_LABELS, themeLabel } from '../settings/labels'
import { currentWindowId, dispatch, hostInfo, useAppState, useWindow } from '../store'
import { requestUi } from '../ui'

// Hostnames come all lower case on macOS and all upper case on Windows; show them as names.
function machineName(hostname: string): string {
  const oneCase = hostname === hostname.toLowerCase() || hostname === hostname.toUpperCase()
  return oneCase ? hostname.charAt(0).toUpperCase() + hostname.slice(1).toLowerCase() : hostname
}

export function StatusBar(): React.JSX.Element {
  const theme = useAppState((s) => s.theme)
  const textSize = useAppState((s) => s.textSize)
  const commandBar = useWindow().commandBar
  return (
    <footer className="statusbar">
      <button
        className="status-item"
        title="Change in Settings"
        onClick={() => requestUi('settings')}
      >
        Theme <strong>{themeLabel(theme)}</strong>
      </button>
      <button
        className="status-item"
        title="Change in Settings"
        onClick={() => requestUi('settings')}
      >
        Text <strong>{TEXT_SIZE_LABELS[textSize]}</strong>
        <span className="num">{Math.round(TEXT_SCALE[textSize] * 100)}%</span>
      </button>
      <span
        className="status-item"
        title="Daily history comes from Massive. Live quotes arrive with the broker stream in phase 2."
      >
        Data <strong>No live source</strong>
      </span>
      <span className="status-spacer" />
      {!commandBar && (
        <button
          className="status-item command-hint"
          title="Show the command bar"
          onClick={() =>
            dispatch({ type: 'setCommandBar', window: currentWindowId(), visible: true })
          }
        >
          <kbd className="keycap">Ctrl</kbd>
          <kbd className="keycap">`</kbd>
          command bar
        </button>
      )}
      <span className="status-item machine" title="This machine">
        {machineName(hostInfo().hostname)}
      </span>
    </footer>
  )
}
