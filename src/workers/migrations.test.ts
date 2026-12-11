import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { MIGRATIONS, migrate } from './migrations'

const version = (db: DatabaseSync): number =>
  (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version

describe('migrate', () => {
  it('brings a new database to the latest schema and is safe to run again', () => {
    const db = new DatabaseSync(':memory:')
    migrate(db)
    db.prepare("INSERT INTO settings (key, value) VALUES ('theme', '\"dark\"')").run()
    migrate(db)
    expect(version(db)).toBe(MIGRATIONS.length)
    expect(db.prepare('SELECT value FROM settings').get()).toEqual({ value: '"dark"' })
  })

  it('refuses a database written by a newer version', () => {
    const db = new DatabaseSync(':memory:')
    db.exec(`PRAGMA user_version = ${MIGRATIONS.length + 1}`)
    expect(() => migrate(db)).toThrow('newer version of Alyson')
  })
})
