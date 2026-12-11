import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { AlysonApi } from '../shared/api'
import type { AppState } from '../shared/state'

const api: AlysonApi = {
  runCheck: (name) => ipcRenderer.invoke('checks:run', name),
  connect: () => ipcRenderer.invoke('state:connect'),
  onState: (listener) => {
    const handler = (_: IpcRendererEvent, state: AppState): void => listener(state)
    ipcRenderer.on('state', handler)
    return () => ipcRenderer.removeListener('state', handler)
  },
  dispatch: (action) => ipcRenderer.send('state:dispatch', action)
}

contextBridge.exposeInMainWorld('api', api)
