import { app, BrowserWindow, ipcMain, type WebContents } from 'electron'
import brokerPath from '../workers/broker?modulePath'
import type {
  BrokerEvent,
  BrokerMethods,
  Credentials,
  CredentialsResult,
  Subscription
} from '../shared/broker'
import { readSecret, writeSecret } from './secrets'
import { cleanSubscriptions, SubscriptionSet } from './subscriptions'
import { workerHandle } from './worker'

// --synthetic-feed (development and capture mode) streams made-up data instead of Tastytrade.
const broker = workerHandle<BrokerMethods, BrokerEvent>(brokerPath, 'Alyson broker', () => [
  app.getVersion(),
  ...(process.argv.includes('--synthetic-feed') ? ['--synthetic-feed'] : [])
])

// For features in the main process that work with the broker, such as the alert engine.
export const brokerCall = broker.call
export const onBrokerEvent = broker.onEvent
export const onBrokerStarted = broker.onStarted

const SYMBOL = /^[A-Z][A-Z0-9./-]{0,11}$/
// Tastytrade does not document the formats; these bounds only keep out what is plainly wrong.
const CREDENTIAL = /^[\x21-\x7e]{8,4096}$/

const subscriptions = new SubscriptionSet()
let sendTimer: NodeJS.Timeout | undefined

function sendSubscriptions(): void {
  clearTimeout(sendTimer)
  // Windows mounting and unmounting panels together settle into one change.
  sendTimer = setTimeout(
    () => void broker.call('setSubscriptions', subscriptions.union()).catch(console.error),
    30
  )
}

// Subscriptions held by something other than a window, such as the alert engine.
export function setSubscriptionSource(source: string, subs: Subscription[]): void {
  if (subscriptions.set(source, subs)) sendSubscriptions()
}

async function storedCredentials(): Promise<Credentials | null> {
  try {
    const value = JSON.parse((await readSecret('tastytrade')) ?? 'null') as Credentials | null
    return value?.clientSecret && value.refreshToken ? value : null
  } catch {
    return null
  }
}

function checkCredentials(input: unknown): Credentials | null {
  if (typeof input !== 'object' || input === null) return null
  const { clientSecret, refreshToken } = input as Record<string, unknown>
  if (typeof clientSecret !== 'string' || typeof refreshToken !== 'string') return null
  const credentials = { clientSecret: clientSecret.trim(), refreshToken: refreshToken.trim() }
  return CREDENTIAL.test(credentials.clientSecret) && CREDENTIAL.test(credentials.refreshToken)
    ? credentials
    : null
}

// New credentials are tried before they are saved, so a typo never replaces working ones.
async function setCredentials(input: unknown): Promise<CredentialsResult> {
  if (input === null) {
    await writeSecret('tastytrade', null)
    await broker.call('connect', null)
    return { saved: false }
  }
  const credentials = checkCredentials(input)
  if (!credentials) {
    return { saved: false, error: 'Those do not look like a client secret and refresh token' }
  }
  const error = await broker.call('verify', credentials)
  if (error) return { saved: false, error }
  try {
    await writeSecret('tastytrade', JSON.stringify(credentials))
  } catch (e) {
    return { saved: false, error: (e as Error).message }
  }
  await broker.call('connect', credentials)
  return { saved: true }
}

const tracked = new Set<number>()

function subscribeWindow(sender: WebContents, input: unknown): void {
  const source = `window:${sender.id}`
  if (!tracked.has(sender.id)) {
    tracked.add(sender.id)
    sender.once('destroyed', () => {
      tracked.delete(sender.id)
      if (subscriptions.remove(source)) sendSubscriptions()
    })
  }
  if (subscriptions.set(source, cleanSubscriptions(input, Date.now()))) sendSubscriptions()
}

function toWindows(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(channel, payload)
  }
}

export function startBroker(): void {
  // After a restart the process holds nothing: sign in again and resubscribe.
  broker.onStarted(() => {
    void storedCredentials()
      .then((credentials) => credentials && broker.call('connect', credentials))
      .catch(console.error)
    if (subscriptions.union().length) sendSubscriptions()
  })
  broker.onEvent((event) => {
    if (event.event === 'status') toWindows('broker:status', event.status)
    else if (event.event === 'market') toWindows('broker:market', event.batch)
  })

  ipcMain.handle('broker:status', () => broker.call('status'))
  ipcMain.handle('broker:setCredentials', (_, input: unknown) => setCredentials(input))
  ipcMain.handle('broker:balances', (_, account: unknown) =>
    broker.call('balances', String(account))
  )
  ipcMain.handle('broker:positions', (_, account: unknown) =>
    broker.call('positions', String(account))
  )
  ipcMain.handle('broker:chain', (_, symbol: unknown) => {
    if (typeof symbol !== 'string' || !SYMBOL.test(symbol)) throw new Error('Not a symbol')
    return broker.call('chain', symbol)
  })
  ipcMain.on('broker:subscribe', (event, input: unknown) => subscribeWindow(event.sender, input))
  ipcMain.handle('broker:candles', (_, key: unknown) => broker.call('candles', String(key)))
  ipcMain.handle('broker:latest', (_, keys: unknown) =>
    broker.call(
      'latest',
      Array.isArray(keys) ? keys.filter((k) => typeof k === 'string').slice(0, 5000) : []
    )
  )

  // Start signing in at launch rather than when a window first asks.
  void broker.call('status').catch(console.error)
}

export const stopBroker = broker.stop
