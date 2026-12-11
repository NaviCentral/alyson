import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { DEFAULT_STATE } from '../shared/defaults'
import { loadState, saveState } from './db'
import { migrate } from './migrations'

describe('saved state', () => {
  it('keeps the theme everywhere and the rest per screen arrangement', () => {
    const db = new DatabaseSync(':memory:')
    migrate(db)
    saveState(db, { ...DEFAULT_STATE, displayKey: 'laptop', theme: 'light', textSize: 'bigger' })

    expect(loadState(db, 'laptop')).toMatchObject({ theme: 'light', textSize: 'bigger' })
    expect(loadState(db, 'desk')).toEqual({ theme: 'light' })
  })

  it('ignores saved state from an incompatible version', () => {
    const db = new DatabaseSync(':memory:')
    migrate(db)
    db.prepare("INSERT INTO settings (key, value) VALUES ('display:laptop', ?)").run(
      JSON.stringify({ version: 0, textSize: 'biggest' })
    )
    expect(loadState(db, 'laptop')).toBeNull()
  })
})
