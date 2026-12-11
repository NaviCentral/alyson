import type { DatabaseSync } from 'node:sqlite'
import { HISTORY_LIMIT } from '../shared/commands'

// A command run again moves to the front instead of appearing twice.
export function addHistory(db: DatabaseSync, text: string): void {
  db.prepare('DELETE FROM command_history WHERE text = ?').run(text)
  db.prepare('INSERT INTO command_history (text) VALUES (?)').run(text)
  db.prepare(
    'DELETE FROM command_history WHERE id NOT IN (SELECT id FROM command_history ORDER BY id DESC LIMIT ?)'
  ).run(HISTORY_LIMIT)
}

export function recentHistory(db: DatabaseSync, limit: number): string[] {
  const rows = db.prepare('SELECT text FROM command_history ORDER BY id DESC LIMIT ?').all(limit)
  return rows.map((row) => String(row.text))
}
