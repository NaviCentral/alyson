import type { DatabaseSync } from 'node:sqlite'
import type { WindowPlacement } from '../shared/services'
import type { WindowId } from '../shared/state'

// The maximized flag rides inside the bounds JSON because window_bounds has no column for it.
export function getWindowPlacement(
  db: DatabaseSync,
  displayKey: string,
  windowId: WindowId
): WindowPlacement | null {
  const row = db
    .prepare(
      'SELECT bounds, full_screen FROM window_bounds WHERE display_key = ? AND window_id = ?'
    )
    .get(displayKey, windowId) as { bounds: string; full_screen: number } | undefined
  if (!row) return null
  const { maximized = false, ...bounds } = JSON.parse(row.bounds)
  return { bounds, maximized, fullScreen: row.full_screen === 1 }
}

export function saveWindowPlacement(
  db: DatabaseSync,
  displayKey: string,
  windowId: WindowId,
  placement: WindowPlacement
): void {
  db.prepare(
    `INSERT INTO window_bounds (display_key, window_id, bounds, full_screen) VALUES (?, ?, ?, ?)
     ON CONFLICT(display_key, window_id) DO UPDATE
       SET bounds = excluded.bounds, full_screen = excluded.full_screen`
  ).run(
    displayKey,
    windowId,
    JSON.stringify({ ...placement.bounds, maximized: placement.maximized }),
    placement.fullScreen ? 1 : 0
  )
}
