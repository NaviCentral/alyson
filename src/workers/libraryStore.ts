import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { LibraryItem, NewLibraryItem } from '../shared/library'

// Every change returns all the items as they are after it, so windows never show a list read
// before a later change. Items arrive checked by the main process.

interface ItemRow {
  id: string
  name: string
  kind: LibraryItem['kind']
  description: string
  body: string
  created_at: number
  updated_at: number
}

// The kind's own fields, kept in `body`.
function bodyOf(item: NewLibraryItem): string {
  switch (item.kind) {
    case 'macro':
      return JSON.stringify({ params: item.params, steps: item.steps })
    case 'chart':
      return JSON.stringify({ chart: item.chart })
    case 'layout':
      return JSON.stringify({ module: item.module, layout: item.layout })
  }
}

const toItem = (row: ItemRow): LibraryItem =>
  ({
    id: row.id,
    name: row.name,
    kind: row.kind,
    description: row.description,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...JSON.parse(row.body)
  }) as LibraryItem

export function listLibrary(db: DatabaseSync): LibraryItem[] {
  const rows = db.prepare('SELECT * FROM library_items ORDER BY name').all()
  return (rows as unknown as ItemRow[]).map(toItem)
}

export function addLibraryItem(db: DatabaseSync, item: NewLibraryItem): LibraryItem[] {
  const now = Date.now()
  db.prepare(
    `INSERT INTO library_items (id, name, kind, description, body, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(randomUUID(), item.name, item.kind, item.description, bodyOf(item), now, now)
  return listLibrary(db)
}

export function updateLibraryItem(
  db: DatabaseSync,
  id: string,
  item: NewLibraryItem
): LibraryItem[] {
  db.prepare(
    `UPDATE library_items SET name = ?, kind = ?, description = ?, body = ?, updated_at = ?
     WHERE id = ?`
  ).run(item.name, item.kind, item.description, bodyOf(item), Date.now(), id)
  return listLibrary(db)
}

export function deleteLibraryItem(db: DatabaseSync, id: string): LibraryItem[] {
  db.prepare('DELETE FROM library_items WHERE id = ?').run(id)
  return listLibrary(db)
}
