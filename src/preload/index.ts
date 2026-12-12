import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { AlertLogEntry, AlertRule } from '../shared/alerts'
import type { AlysonApi, UiRequest } from '../shared/api'
import type { BrokerStatus, MarketBatch } from '../shared/broker'
import type { LibraryItem } from '../shared/library'
import type { DailyBarsUpdate } from '../shared/market'
import type { ResearchUpdate } from '../shared/research'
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
  },
  alerts: {
    rules: () => ipcRenderer.invoke('alerts:rules'),
    log: (limit) => ipcRenderer.invoke('alerts:log', limit),
    add: (rule) => ipcRenderer.invoke('alerts:add', rule),
    update: (id, changes) => ipcRenderer.invoke('alerts:update', id, changes),
    remove: (id) => ipcRenderer.invoke('alerts:remove', id),
    onRules: (listener) => {
      const handler = (_: IpcRendererEvent, rules: AlertRule[]): void => listener(rules)
      ipcRenderer.on('alerts:rules', handler)
      return () => ipcRenderer.removeListener('alerts:rules', handler)
    },
    onFired: (listener) => {
      const handler = (_: IpcRendererEvent, entry: AlertLogEntry): void => listener(entry)
      ipcRenderer.on('alerts:fired', handler)
      return () => ipcRenderer.removeListener('alerts:fired', handler)
    }
  },
  library: {
    items: () => ipcRenderer.invoke('library:items'),
    add: (item) => ipcRenderer.invoke('library:add', item),
    update: (id, item) => ipcRenderer.invoke('library:update', id, item),
    remove: (id) => ipcRenderer.invoke('library:remove', id),
    onItems: (listener) => {
      const handler = (_: IpcRendererEvent, items: LibraryItem[]): void => listener(items)
      ipcRenderer.on('library:items', handler)
      return () => ipcRenderer.removeListener('library:items', handler)
    }
  },
  claude: {
    translate: (text) => ipcRenderer.invoke('claude:translate', text)
  },
  research: {
    conversations: () => ipcRenderer.invoke('research:conversations'),
    messages: (conversationId) => ipcRenderer.invoke('research:messages', conversationId),
    send: (request) => ipcRenderer.invoke('research:send', request),
    cancel: (conversationId) => ipcRenderer.invoke('research:cancel', conversationId),
    remove: (conversationId) => ipcRenderer.invoke('research:remove', conversationId),
    onUpdate: (listener) => {
      const handler = (_: IpcRendererEvent, update: ResearchUpdate): void => listener(update)
      ipcRenderer.on('research:update', handler)
      return () => ipcRenderer.removeListener('research:update', handler)
    }
  }
}

contextBridge.exposeInMainWorld('api', api)
