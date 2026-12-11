import { DatabaseSync } from 'node:sqlite'
import type { AppState } from '../shared/state'
import { migrate } from './migrations'

// Bump when a change to AppState makes saved state unreadable; saved state from an older
// version is then ignored and the defaults are used.
const STATE_VERSION = 1

export function openDatabase(file: string): DatabaseSync {
  const db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;')
  migrate(db)
  return db
}

export function transaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function getSetting(db: DatabaseSync, key: string): unknown {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    { value: string } | undefined
  return row ? JSON.parse(row.value) : undefined
}

export function setSetting(db: DatabaseSync, key: string, value: unknown): void {
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
  ).run(key, JSON.stringify(value))
}

type DisplayState = Pick<AppState, 'textSize' | 'windows' | 'layouts'> & { version: number }

// The theme follows the user everywhere; text size, windows and layouts are kept per arrangement
// of screens, so a laptop on its own and the same laptop at a desk each restore what fits.
export function loadState(db: DatabaseSync, displayKey: string): Partial<AppState> | null {
  const theme = getSetting(db, 'theme') as AppState['theme'] | undefined
  const display = getSetting(db, `display:${displayKey}`) as DisplayState | undefined
  const usable = display?.version === STATE_VERSION ? display : undefined
  if (!theme && !usable) return null
  return {
    ...(theme && { theme }),
    ...(usable && { textSize: usable.textSize, windows: usable.windows, layouts: usable.layouts })
  }
}

export function saveState(db: DatabaseSync, state: AppState): void {
  const display: DisplayState = {
    version: STATE_VERSION,
    textSize: state.textSize,
    windows: state.windows,
    layouts: state.layouts
  }
  db.exec('BEGIN')
  try {
    setSetting(db, 'theme', state.theme)
    setSetting(db, `display:${state.displayKey}`, display)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
