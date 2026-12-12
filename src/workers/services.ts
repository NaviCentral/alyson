import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { ServiceEvent, ServiceMethods } from '../shared/services'
import {
  addAlertRule,
  alertLog,
  deleteAlertRule,
  listAlertRules,
  logAlert,
  updateAlertRule
} from './alertStore'
import { DailyBarsService, getWatchlist } from './bars'
import { Massive } from './massive'
import { runCheck } from './checks'
import { loadState, openDatabase, saveState } from './db'
import { addHistory, recentHistory } from './history'
import { emit, serve } from './serve'
import { getWindowPlacement, saveWindowPlacement } from './windowBounds'

const dataDir = process.argv[2]

let database: DatabaseSync | undefined
const db = (): DatabaseSync => (database ??= openDatabase(join(dataDir, 'alyson.db')))

const dailyBars = new DailyBarsService(db, new Massive(), (update) =>
  emit<ServiceEvent>({ event: 'dailyBars', update })
)

serve<ServiceMethods>({
  setMassiveKey: (key) => dailyBars.setKey(key),
  getDailyBars: (symbol, range, options) => dailyBars.get(symbol, range, options),
  getWatchlist: () => getWatchlist(db()),

  check: (name) => runCheck(name, dataDir),
  loadState: (displayKey) => loadState(db(), displayKey),
  saveState: (state) => saveState(db(), state),
  addHistory: (text) => addHistory(db(), text),
  recentHistory: (limit) => recentHistory(db(), limit),
  getWindowPlacement: (displayKey, windowId) => getWindowPlacement(db(), displayKey, windowId),
  saveWindowPlacement: (displayKey, windowId, placement) =>
    saveWindowPlacement(db(), displayKey, windowId, placement),

  alertRules: () => listAlertRules(db()),
  addAlertRule: (rule) => addAlertRule(db(), rule),
  updateAlertRule: (id, changes) => updateAlertRule(db(), id, changes),
  deleteAlertRule: (id) => deleteAlertRule(db(), id),
  logAlert: (firing) => logAlert(db(), firing),
  alertLog: (limit) => alertLog(db(), limit)
})
