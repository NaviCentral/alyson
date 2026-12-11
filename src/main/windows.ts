import {
  app,
  BrowserWindow,
  nativeTheme,
  screen,
  shell,
  type Display,
  type Rectangle,
  type WebContents
} from 'electron'
import { join } from 'node:path'
import { is } from '@electron-toolkit/utils'
import type { TitleBarMetrics } from '../shared/api'
import type { WindowPlacement } from '../shared/services'
import type { Action, AppState, ModuleId, WindowId } from '../shared/state'
import { minimumSize, placeWindow } from './placement'
import { call } from './services'
import { currentDisplayKey, dispatch, getState, subscribe } from './store'

const isMac = process.platform === 'darwin'

// The base of each theme's --bg, so a new window opens in the right colour instead of flashing.
function windowBackground(): string {
  const theme = getState().theme
  const system = theme === 'system'
  if (theme === 'high-contrast' || (system && nativeTheme.shouldUseHighContrastColors)) {
    return '#000000'
  }
  return theme === 'light' || (system && !nativeTheme.shouldUseDarkColors) ? '#e7ecf5' : '#070b14'
}

const windows = new Map<WindowId, BrowserWindow>()
const byContents = new Map<number, WindowId>()
// Windows already on their way out, so reconciling does not close or dock them twice.
const closing = new Set<WindowId>()
const saveTimers = new Map<WindowId, NodeJS.Timeout>()
let quitting = false
// macOS keeps running when the main window is closed; it comes back from the Dock or a dock.
let mainClosed = false
let opening = Promise.resolve()

export function windowIdFor(contentsId: number): WindowId | undefined {
  return byContents.get(contentsId)
}

const moduleOf = (id: `detached:${ModuleId}`): ModuleId => id.slice('detached:'.length) as ModuleId

// `offscreen` renders without ever showing the window; the capture mode uses it.
export function openWindow(id: WindowId, offscreen = false, bounds?: Rectangle): BrowserWindow {
  const existing = windows.get(id)
  if (existing) return existing

  const min = bounds && minimumSize(screen.getDisplayMatching(bounds))
  const window = new BrowserWindow({
    ...(bounds ?? { width: 1920, height: 1080 }),
    minWidth: min?.width,
    minHeight: min?.height,
    title: 'Alyson',
    show: false,
    backgroundColor: windowBackground(),
    // The in-app title bar carries every control, so nothing depends on the OS title bar and
    // full screen loses nothing. The renderer reports its position to line the OS buttons up.
    titleBarStyle: 'hidden',
    ...(isMac
      ? { trafficLightPosition: { x: 18, y: 26 } }
      : { titleBarOverlay: { color: 'rgba(0, 0, 0, 0)', symbolColor: '#a3b3d3', height: 48 } }),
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
    closing.delete(id)
    clearTimeout(saveTimers.get(id))
  })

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
  // A window that has just left the state is closing; it must not render without its slice.
  for (const [id, window] of windows) {
    if (state.windows[id] && !window.isDestroyed()) window.webContents.send('state', state)
  }
}

// Normal bounds, because Windows parks a minimized window at -32000 and that matches no screen.
const screenOf = (window: BrowserWindow): Display =>
  screen.getDisplayMatching(window.getNormalBounds())

function fitMinimumSize(window: BrowserWindow): void {
  if (window.isDestroyed() || window.isFullScreen() || window.isMinimized()) return
  const { width, height } = minimumSize(screenOf(window))
  window.setMinimumSize(width, height)
}

function savePlacement(id: WindowId): Promise<void> {
  clearTimeout(saveTimers.get(id))
  saveTimers.delete(id)
  const window = windows.get(id)
  if (!window || window.isDestroyed()) return Promise.resolve()
  const placement: WindowPlacement = {
    bounds: window.getNormalBounds(),
    maximized: window.isMaximized(),
    fullScreen: window.isFullScreen()
  }
  return call('saveWindowPlacement', currentDisplayKey(), id, placement).catch(console.error)
}

function schedulePlacementSave(id: WindowId): void {
  if (quitting) return
  clearTimeout(saveTimers.get(id))
  saveTimers.set(
    id,
    setTimeout(() => {
      const window = windows.get(id)
      if (window) fitMinimumSize(window)
      void savePlacement(id)
    }, 500)
  )
}

export async function flushWindows(): Promise<void> {
  await Promise.all([...windows.keys()].map(savePlacement))
}

function followFullScreen(id: WindowId, fullScreen: boolean): void {
  const current = getState().windows[id]
  if (current && current.fullScreen !== fullScreen) {
    dispatch({ type: 'setFullScreen', window: id, fullScreen })
  }
  schedulePlacementSave(id)
}

function onClose(id: WindowId): void {
  if (quitting) return
  void savePlacement(id)
  if (closing.has(id)) return
  closing.add(id)
  if (id === 'main') {
    if (isMac) mainClosed = true
    else app.quit()
  } else if (getState().windows[id]) {
    dispatch({ type: 'dockModule', module: moduleOf(id) })
  }
}

function manage(id: WindowId, window: BrowserWindow, placement: WindowPlacement): void {
  window.once('ready-to-show', () => {
    // maximize() shows a window without focusing it, and a newly detached module should have focus.
    if (placement.maximized) {
      window.maximize()
      window.focus()
    } else window.show()
    if (placement.fullScreen) window.setFullScreen(true)
  })
  const save = (): void => schedulePlacementSave(id)
  window.on('move', save)
  window.on('resize', save)
  window.on('maximize', save)
  window.on('unmaximize', save)
  window.on('enter-full-screen', () => followFullScreen(id, true))
  window.on('leave-full-screen', () => followFullScreen(id, false))
  window.on('close', () => onClose(id))
}

async function open(id: WindowId): Promise<void> {
  const saved = await call('getWindowPlacement', currentDisplayKey(), id).catch(() => null)
  const wanted = getState().windows[id]
  if (!wanted || windows.has(id) || quitting) return
  const main = id === 'main' ? undefined : windows.get('main')
  const bounds = placeWindow(
    saved?.bounds ?? null,
    screen.getAllDisplays(),
    screen.getPrimaryDisplay(),
    main && screenOf(main)
  )
  // A detached module returns full screen if it left that way, though detaching resets the flag.
  const fullScreen = wanted.fullScreen || (saved?.fullScreen ?? false)
  manage(id, openWindow(id, false, bounds), {
    bounds,
    maximized: saved?.maximized ?? false,
    fullScreen
  })
}

// Opens one window at a time, main first, so a detached window knows which screen to avoid.
function openMissing(): void {
  opening = opening
    .then(async () => {
      const ids = Object.keys(getState().windows) as WindowId[]
      for (const id of ['main' as const, ...ids.filter((w) => w !== 'main')]) {
        if (quitting) return
        if (windows.has(id) || (id === 'main' && mainClosed)) continue
        await open(id)
      }
    })
    .catch(console.error)
}

function reveal(id: WindowId): void {
  const window = windows.get(id)
  if (!window) {
    if (id === 'main') {
      mainClosed = false
      openMissing()
    }
    return
  }
  if (window.isMinimized()) window.restore()
  // A window still loading shows and focuses itself when ready.
  else if (!window.isVisible()) return
  window.focus()
}

function reconcile(state: AppState, previous?: AppState): void {
  let docked = false
  for (const [id, window] of windows) {
    const wanted = state.windows[id]
    if (!wanted) {
      if (closing.has(id)) continue
      closing.add(id)
      window.close()
      docked = true
      continue
    }
    const changed = wanted.fullScreen !== previous?.windows[id]?.fullScreen
    if (changed && wanted.fullScreen !== window.isFullScreen())
      window.setFullScreen(wanted.fullScreen)
  }
  if (docked) reveal('main')
  openMissing()
}

// Picking a module that lives in another window brings that window forward instead.
export function followAction(action: Action): void {
  if (action.type !== 'showModule') return
  const all = getState().windows
  if (all[action.window]?.modules.includes(action.module)) return
  const holder = (Object.keys(all) as WindowId[]).find((id) =>
    all[id]?.modules.includes(action.module)
  )
  if (holder) reveal(holder)
}

export function applyTitleBar(contents: WebContents, metrics: TitleBarMetrics): void {
  const window = BrowserWindow.fromWebContents(contents)
  const centre = Math.round(Number(metrics?.centreY))
  if (!window || !Number.isFinite(centre) || centre < 8 || centre > 120) return
  if (isMac) {
    window.setWindowButtonPosition({ x: 18, y: centre - 8 })
  } else if (
    typeof metrics.symbolColor === 'string' &&
    typeof metrics.backgroundColor === 'string'
  ) {
    window.setTitleBarOverlay({
      color: metrics.backgroundColor,
      symbolColor: metrics.symbolColor,
      height: centre * 2
    })
  }
}

export function manageWindows(): void {
  app.on('before-quit', () => {
    quitting = true
  })
  app.on('activate', () => {
    if (!windows.has('main')) reveal('main')
  })
  const fitAll = (): void => windows.forEach(fitMinimumSize)
  screen.on('display-added', fitAll)
  screen.on('display-removed', fitAll)
  screen.on('display-metrics-changed', fitAll)
  subscribe(reconcile)
  reconcile(getState())
}
