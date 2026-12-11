import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { HISTORY_LIMIT } from '../shared/commands'
import { addHistory, recentHistory } from './history'
import { migrate } from './migrations'

describe('command history', () => {
  it('keeps the newest commands, each once, up to the limit', () => {
    const db = new DatabaseSync(':memory:')
    migrate(db)
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) addHistory(db, `CMD ${i}`)
    addHistory(db, 'CMD 10')

    const history = recentHistory(db, HISTORY_LIMIT + 10)
    expect(history).toHaveLength(HISTORY_LIMIT)
    expect(history.slice(0, 2)).toEqual(['CMD 10', `CMD ${HISTORY_LIMIT + 4}`])
    expect(history.filter((t) => t === 'CMD 10')).toHaveLength(1)
    expect(history).not.toContain('CMD 0')
  })
})
