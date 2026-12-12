import { BrowserWindow, ipcMain } from 'electron'
import { RANGES, type Range } from '../shared/chart'
import type { DailyBarsOptions, MassiveKeyStatus } from '../shared/market'
import { readSecret, writeSecret } from './secrets'
import { call, onServiceEvent, onServicesStarted } from './services'

const SYMBOL = /^[A-Z][A-Z0-9.-]{0,9}$/
const KEY = /^[A-Za-z0-9_-]{16,128}$/
const MAX_LOOKBACK = 1000

const sendKey = async (): Promise<void> => call('setMassiveKey', await readSecret('massive'))

const keyStatus = async (error?: string): Promise<MassiveKeyStatus> => ({
  set: (await readSecret('massive')) !== null,
  ...(error && { error })
})

async function setKey(key: unknown): Promise<MassiveKeyStatus> {
  const value = typeof key === 'string' ? key.trim() : null
  if (key !== null && !(value && KEY.test(value))) {
    return keyStatus('That does not look like a Massive key')
  }
  try {
    await writeSecret('massive', value)
  } catch (error) {
    return keyStatus((error as Error).message)
  }
  await sendKey()
  return { set: value !== null }
}

// Market data IPC, and handing the Massive key to the services worker whenever it starts.
export function startMarketData(): void {
  onServicesStarted(() => void sendKey().catch(() => {}))
  onServiceEvent((event) => {
    if (event.event !== 'dailyBars') return
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send('market:dailyBars', event.update)
    }
  })

  ipcMain.handle(
    'market:dailyBars',
    (_, symbol: unknown, range: unknown, options?: DailyBarsOptions) => {
      if (typeof symbol !== 'string' || !SYMBOL.test(symbol)) throw new Error('Not a symbol')
      if (!RANGES.includes(range as Range)) throw new Error('Not a range')
      const lookback = Math.min(
        MAX_LOOKBACK,
        Math.max(0, Math.floor(Number(options?.lookback) || 0))
      )
      return call('getDailyBars', symbol, range as Range, {
        lookback,
        urgent: options?.urgent === true
      })
    }
  )
  ipcMain.handle('market:watchlist', () => call('getWatchlist'))
  ipcMain.handle('market:keyStatus', () => keyStatus())
  ipcMain.handle('market:setKey', (_, key: unknown) => setKey(key))
}
