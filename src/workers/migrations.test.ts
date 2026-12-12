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

  it('upgrades a version-1 database in place, keeping its data', () => {
    const db = new DatabaseSync(':memory:')
    db.exec(MIGRATIONS[0])
    db.exec('PRAGMA user_version = 1')
    db.prepare("INSERT INTO settings (key, value) VALUES ('theme', '\"light\"')").run()
    db.prepare("INSERT INTO command_history (text) VALUES ('SPY C 6M')").run()

    migrate(db)

    expect(version(db)).toBe(MIGRATIONS.length)
    expect(db.prepare('SELECT value FROM settings').get()).toEqual({ value: '"light"' })
    expect(db.prepare('SELECT text FROM command_history').get()).toEqual({ text: 'SPY C 6M' })
    db.prepare(
      `INSERT INTO alert_rules (id, symbol, condition, level, price, once, active, created_at)
       VALUES ('r1', 'SPY', 'above', 600, 'last', 1, 1, 0)`
    ).run()
    db.prepare(
      `INSERT INTO alert_log (rule_id, symbol, condition, level, price, fired_at)
       VALUES ('r1', 'SPY', 'above', 600, 600.05, 0)`
    ).run()
    expect(() =>
      db
        .prepare(
          `INSERT INTO alert_rules (id, symbol, condition, level, price, once, active, created_at)
           VALUES ('r2', 'SPY', 'sideways', 600, 'last', 1, 1, 0)`
        )
        .run()
    ).toThrow()
  })

  it('refuses a database written by a newer version', () => {
    const db = new DatabaseSync(':memory:')
    db.exec(`PRAGMA user_version = ${MIGRATIONS.length + 1}`)
    expect(() => migrate(db)).toThrow('newer version of Alyson')
  })
})
