import { app } from 'electron'
import { writeFileSync } from 'node:fs'
import type { UiRequest } from '../shared/api'
import type { Action } from '../shared/state'
import { stopBroker } from './broker'
import { stopServices } from './services'
import { dispatch, loadStore, subscribe } from './store'
import { broadcast, openWindow } from './windows'

const option = (name: string): string | undefined =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)

// Development aid: renders the main window off-screen, applies actions, takes a 1920 x 1080
// screenshot and quits. Use with --data-dir so the owner's own settings are not touched:
//   electron . --data-dir=/tmp/alyson-capture --capture=shot.png
//     [--capture-actions='[{"type":"setTheme","theme":"light"}]'] [--capture-ui=settings]
//     [--synthetic-feed] [--capture-wait=ms]
// --synthetic-feed fills quotes, candles and greeks with made-up data; --capture-wait gives
// streamed panels longer to fill before the screenshot.
export function captureRequested(): boolean {
  const dataDir = option('data-dir')
  if (dataDir) app.setPath('userData', dataDir)
  return option('capture') !== undefined
}

export async function capture(): Promise<void> {
  await loadStore()
  subscribe(broadcast)
  const window = openWindow('main', true)
  await new Promise<void>((resolve) => window.webContents.once('did-finish-load', () => resolve()))
  await new Promise((resolve) => setTimeout(resolve, 800))
  for (const action of JSON.parse(option('capture-actions') ?? '[]') as Action[]) dispatch(action)
  const ui = option('capture-ui') as UiRequest | undefined
  if (ui) window.webContents.send('ui', ui)
  await new Promise((resolve) => setTimeout(resolve, Number(option('capture-wait')) || 1200))
  const image = await window.webContents.capturePage()
  writeFileSync(option('capture')!, image.toPNG())
  stopServices()
  stopBroker()
  app.exit(0)
}
