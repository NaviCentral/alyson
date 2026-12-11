import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import { CHECK_NAMES, type CheckName, type CheckResult } from '../shared/checks'
import { runCheck, stopServices } from './services'

const APP_ID = 'app.alyson.station'

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'Alyson',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true
    }
  })

  window.on('ready-to-show', () => window.show())
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    window.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    window.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// `--self-test` runs the checks without a window, prints JSON and exits non-zero on failure.
// CI passes `--skip-login` because it has no Claude login.
async function selfTest(): Promise<void> {
  const skipLogin = process.argv.includes('--skip-login')
  const results: CheckResult[] = []
  for (const name of CHECK_NAMES.filter((n) => !(skipLogin && n === 'claude-login'))) {
    results.push(await runCheck(name))
  }
  process.stdout.write(JSON.stringify(results, null, 2) + '\n')
  stopServices()
  app.exit(results.every((r) => r.ok) ? 0 : 1)
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId(APP_ID)
  if (process.argv.includes('--self-test')) {
    void selfTest()
    return
  }

  app.on('browser-window-created', (_, window) => optimizer.watchWindowShortcuts(window))
  ipcMain.handle('checks:run', (_, name: CheckName) => runCheck(name))
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', stopServices)
