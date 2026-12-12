import { BrowserWindow } from 'electron'

// Sends to every open window, for lists every window shows (alert rules, the Library).
export function toWindows(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(channel, payload)
  }
}
