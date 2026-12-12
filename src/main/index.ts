import { app, ipcMain } from 'electron'
import { hostname } from 'node:os'
import { electronApp, optimizer } from '@electron-toolkit/utils'
import type { TitleBarMetrics } from '../shared/api'
import { CHECK_NAMES, type CheckName, type CheckResult } from '../shared/checks'
import type { Action } from '../shared/state'
import { startAlerts } from './alerts'
import { startBroker, stopBroker } from './broker'
import { capture, captureRequested } from './capture'
import { startClaude } from './claude'
import { startLibrary } from './library'
import { startMarketData } from './market'
import { startResearch } from './research'
import { call, stopServices } from './services'
import { dispatch, flushStore, getState, loadStore, subscribe } from './store'
import {
  applyTitleBar,
  broadcast,
  flushWindows,
  followAction,
  manageWindows,
  windowIdFor
} from './windows'

const APP_ID = 'app.alyson.station'
const capturing = captureRequested()

// `--self-test` runs the checks without a window, prints JSON and exits non-zero on failure.
// CI passes `--skip-login` because it has no Claude login.
async function selfTest(): Promise<void> {
  const skipLogin = process.argv.includes('--skip-login')
  const results: CheckResult[] = []
  for (const name of CHECK_NAMES.filter((n) => !(skipLogin && n === 'claude-login'))) {
    results.push(await call('check', name))
  }
  process.stdout.write(JSON.stringify(results, null, 2) + '\n')
  stopServices()
  app.exit(results.every((r) => r.ok) ? 0 : 1)
}

function registerIpc(): void {
  ipcMain.handle('checks:run', (_, name: CheckName) => call('check', name))
  ipcMain.handle('state:connect', (event) => ({
    windowId: windowIdFor(event.sender.id),
    state: getState(),
    // The sandboxed renderer cannot read these; the status bar shows the machine's short name.
    hostname: hostname().split('.')[0],
    platform: process.platform
  }))
  ipcMain.on('state:dispatch', (_, action: Action) => {
    if (typeof action?.type !== 'string') return
    dispatch(action)
    followAction(action)
  })
  ipcMain.handle('history:recent', (_, limit: number) => call('recentHistory', limit))
  ipcMain.on('history:add', (_, text: string) => {
    if (typeof text === 'string') void call('addHistory', text).catch(console.error)
  })
  ipcMain.on('window:titleBar', (event, metrics: TitleBarMetrics) =>
    applyTitleBar(event.sender, metrics)
  )
}

app.whenReady().then(async () => {
  electronApp.setAppUserModelId(APP_ID)
  if (process.argv.includes('--self-test')) {
    void selfTest()
    return
  }
  registerIpc()
  startMarketData()
  startBroker()
  startAlerts()
  startLibrary()
  startClaude()
  startResearch()
  if (capturing) {
    void capture()
    return
  }

  app.on('browser-window-created', (_, window) => optimizer.watchWindowShortcuts(window))
  await loadStore()
  subscribe(broadcast)
  manageWindows()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

// Every quit request waits for the one flush; on Windows closing the main window can ask twice.
let flushed = false
let flushing: Promise<unknown> | undefined
app.on('before-quit', (event) => {
  if (flushed || capturing || process.argv.includes('--self-test')) return
  event.preventDefault()
  flushing ??= Promise.all([flushStore(), flushWindows()]).finally(() => {
    flushed = true
    stopServices()
    stopBroker()
    app.quit()
  })
})
