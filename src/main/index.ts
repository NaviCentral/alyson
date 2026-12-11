import { app, BrowserWindow, ipcMain } from 'electron'
import { electronApp, optimizer } from '@electron-toolkit/utils'
import { CHECK_NAMES, type CheckName, type CheckResult } from '../shared/checks'
import type { Action } from '../shared/state'
import { capture, captureRequested } from './capture'
import { call, stopServices } from './services'
import { dispatch, flushStore, getState, loadStore, subscribe } from './store'
import { broadcast, openWindow, windowIdFor } from './windows'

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
    state: getState()
  }))
  ipcMain.on('state:dispatch', (_, action: Action) => {
    if (typeof action?.type === 'string') dispatch(action)
  })
  ipcMain.handle('history:recent', (_, limit: number) => call('recentHistory', limit))
  ipcMain.on('history:add', (_, text: string) => {
    if (typeof text === 'string') void call('addHistory', text).catch(console.error)
  })
}

app.whenReady().then(async () => {
  electronApp.setAppUserModelId(APP_ID)
  if (process.argv.includes('--self-test')) {
    void selfTest()
    return
  }
  registerIpc()
  if (capturing) {
    void capture()
    return
  }

  app.on('browser-window-created', (_, window) => optimizer.watchWindowShortcuts(window))
  await loadStore()
  subscribe(broadcast)
  openWindow('main')

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) openWindow('main')
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

let quitting = false
app.on('before-quit', (event) => {
  if (quitting || capturing || process.argv.includes('--self-test')) return
  event.preventDefault()
  quitting = true
  void flushStore().finally(() => {
    stopServices()
    app.quit()
  })
})
