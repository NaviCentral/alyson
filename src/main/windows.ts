import { BrowserWindow, shell } from 'electron'
import { join } from 'node:path'
import { is } from '@electron-toolkit/utils'
import type { AppState, WindowId } from '../shared/state'

const windows = new Map<WindowId, BrowserWindow>()
const byContents = new Map<number, WindowId>()

export function windowIdFor(contentsId: number): WindowId | undefined {
  return byContents.get(contentsId)
}

// `offscreen` renders without ever showing the window; the capture mode uses it.
export function openWindow(id: WindowId, offscreen = false): BrowserWindow {
  const existing = windows.get(id)
  if (existing) return existing

  const window = new BrowserWindow({
    width: 1920,
    height: 1080,
    title: 'Alyson',
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#070b14',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      offscreen
    }
  })
  const contentsId = window.webContents.id
  windows.set(id, window)
  byContents.set(contentsId, id)
  window.on('closed', () => {
    windows.delete(id)
    byContents.delete(contentsId)
  })

  if (!offscreen) window.on('ready-to-show', () => window.show())
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    window.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    window.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return window
}

export function broadcast(state: AppState): void {
  for (const window of windows.values()) window.webContents.send('state', state)
}
