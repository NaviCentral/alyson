import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { AlysonApi, UiRequest } from '../shared/api'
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
  }
}

contextBridge.exposeInMainWorld('api', api)
