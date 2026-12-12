import { BrowserWindow, ipcMain, Notification } from 'electron'
import { AlertKeeper } from './alertKeeper'
import { brokerCall, onBrokerEvent, onBrokerStarted, setSubscriptionSource } from './broker'
import { call } from './services'

const MAX_LOG = 1000
// Capture mode renders off-screen, so a toast would land on the developer's desktop. On Windows
// the first toast also makes Electron add a Start menu shortcut for the executable.
const quiet = process.argv.some((a) => a.startsWith('--capture='))

function toWindows(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(channel, payload)
  }
}

function showApp(): void {
  const window = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed())
  if (!window) return
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
}

// Held until they close, because a Notification that is garbage collected drops its click.
const shown = new Set<Notification>()

function notify(title: string, body: string): void {
  if (quiet || !Notification.isSupported()) return
  const notification = new Notification({ title, body })
  shown.add(notification)
  // On Windows a toast that times out goes to the notification centre without a close event,
  // so only the newest few are held.
  if (shown.size > 20) shown.delete(shown.values().next().value!)
  notification.on('click', showApp)
  notification.on('close', () => shown.delete(notification))
  notification.on('failed', (_, error) => console.error('Alert notification failed:', error))
  notification.show()
}

const keeper = new AlertKeeper(
  {
    rules: () => call('alertRules'),
    add: (rule) => call('addAlertRule', rule),
    update: (id, changes) => call('updateAlertRule', id, changes),
    remove: (id) => call('deleteAlertRule', id),
    log: (firing) => call('logAlert', firing)
  },
  {
    watch: (active) => {
      void brokerCall('setAlertRules', active).catch(console.error)
      // The rules' quotes keep streaming when no window shows their symbols.
      setSubscriptionSource(
        'alerts',
        active.map((r) => ({ kind: 'quote', symbol: r.symbol }))
      )
    },
    rules: (rules) => toWindows('alerts:rules', rules),
    notify,
    fired: (entry) => toWindows('alerts:fired', entry)
  }
)

export function startAlerts(): void {
  onBrokerStarted(() => keeper.resend())
  onBrokerEvent((event) => {
    if (event.event === 'alert') void keeper.fired(event.firing).catch(console.error)
  })

  ipcMain.handle('alerts:rules', () => keeper.rules)
  ipcMain.handle('alerts:log', (_, limit: unknown) =>
    call('alertLog', Math.min(MAX_LOG, Math.max(1, Math.floor(Number(limit)) || 1)))
  )
  ipcMain.handle('alerts:add', (_, rule: unknown) => keeper.add(rule))
  ipcMain.handle('alerts:update', (_, id: unknown, changes: unknown) => keeper.update(id, changes))
  ipcMain.handle('alerts:remove', (_, id: unknown) => keeper.remove(id))

  void keeper.load().catch(console.error)
}
