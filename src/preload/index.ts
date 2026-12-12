import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { AlysonApi, UiRequest } from '../shared/api'
import type { BrokerStatus, MarketBatch } from '../shared/broker'
import type { DailyBarsUpdate } from '../shared/market'
import type { AppState } from '../shared/state'

const api: AlysonApi = {
  runCheck: (name) => ipcRenderer.invoke('checks:run', name),
  connect: () => ipcRenderer.invoke('state:connect'),
  setTitleBar: (metrics) => ipcRenderer.send('window:titleBar', metrics),
  onState: (listener) => {
    const handler = (_: IpcRendererEvent, state: AppState): void => listener(state)
    ipcRenderer.on('state', handler)
    return () => ipcRenderer.removeListener('state', handler)
  },
  dispatch: (action) => ipcRenderer.send('state:dispatch', action),
  addHistory: (text) => ipcRenderer.send('history:add', text),
  recentHistory: (limit) => ipcRenderer.invoke('history:recent', limit),
  onUi: (listener) => {
    const handler = (_: IpcRendererEvent, request: UiRequest): void => listener(request)
    ipcRenderer.on('ui', handler)
    return () => ipcRenderer.removeListener('ui', handler)
  },
  market: {
    dailyBars: (symbol, range, options) =>
      ipcRenderer.invoke('market:dailyBars', symbol, range, options),
    watchlist: () => ipcRenderer.invoke('market:watchlist'),
    keyStatus: () => ipcRenderer.invoke('market:keyStatus'),
    setKey: (key) => ipcRenderer.invoke('market:setKey', key),
    onDailyBars: (listener) => {
      const handler = (_: IpcRendererEvent, update: DailyBarsUpdate): void => listener(update)
      ipcRenderer.on('market:dailyBars', handler)
      return () => ipcRenderer.removeListener('market:dailyBars', handler)
    }
  },
  broker: {
    status: () => ipcRenderer.invoke('broker:status'),
    onStatus: (listener) => {
      const handler = (_: IpcRendererEvent, status: BrokerStatus): void => listener(status)
      ipcRenderer.on('broker:status', handler)
      return () => ipcRenderer.removeListener('broker:status', handler)
    },
    setCredentials: (credentials) => ipcRenderer.invoke('broker:setCredentials', credentials),
    balances: (account) => ipcRenderer.invoke('broker:balances', account),
    positions: (account) => ipcRenderer.invoke('broker:positions', account),
    chain: (symbol) => ipcRenderer.invoke('broker:chain', symbol),
    subscribe: (subscriptions) => ipcRenderer.send('broker:subscribe', subscriptions),
    candles: (key) => ipcRenderer.invoke('broker:candles', key),
    latest: (keys) => ipcRenderer.invoke('broker:latest', keys),
    onMarket: (listener) => {
      const handler = (_: IpcRendererEvent, batch: MarketBatch): void => listener(batch)
      ipcRenderer.on('broker:market', handler)
      return () => ipcRenderer.removeListener('broker:market', handler)
    }
  }
}

contextBridge.exposeInMainWorld('api', api)
