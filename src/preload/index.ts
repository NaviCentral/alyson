import { contextBridge, ipcRenderer } from 'electron'
import type { AlysonApi } from '../shared/checks'

const api: AlysonApi = {
  runCheck: (name) => ipcRenderer.invoke('checks:run', name)
}

contextBridge.exposeInMainWorld('api', api)
