import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type {
  ServiceMethod,
  ServiceMethods,
  ServiceRequest,
  ServiceResponse
} from '../shared/services'
import { runCheck } from './checks'
import { loadState, openDatabase, saveState } from './db'
import { addHistory, recentHistory } from './history'
import { getWindowPlacement, saveWindowPlacement } from './windowBounds'

const dataDir = process.argv[2]

let database: DatabaseSync | undefined
const db = (): DatabaseSync => (database ??= openDatabase(join(dataDir, 'alyson.db')))

type Handlers = {
  [M in ServiceMethod]: (
    ...params: Parameters<ServiceMethods[M]>
  ) => ReturnType<ServiceMethods[M]> | Promise<ReturnType<ServiceMethods[M]>>
}

const handlers: Handlers = {
  check: (name) => runCheck(name, dataDir),
  loadState: (displayKey) => loadState(db(), displayKey),
  saveState: (state) => saveState(db(), state),
  addHistory: (text) => addHistory(db(), text),
  recentHistory: (limit) => recentHistory(db(), limit),
  getWindowPlacement: (displayKey, windowId) => getWindowPlacement(db(), displayKey, windowId),
  saveWindowPlacement: (displayKey, windowId, placement) =>
    saveWindowPlacement(db(), displayKey, windowId, placement)
}

process.parentPort.on('message', async ({ data }: { data: ServiceRequest }) => {
  let response: ServiceResponse
  try {
    const handler = handlers[data.method] as (...params: unknown[]) => unknown
    response = { id: data.id, ok: true, value: await handler(...data.params) }
  } catch (error) {
    response = {
      id: data.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    }
  }
  process.parentPort.postMessage(response)
})
