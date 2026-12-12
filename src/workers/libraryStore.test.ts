import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import type { ChartSpec } from '../shared/chart'
import { DEFAULT_LAYOUTS } from '../shared/defaults'
import type { NewLibraryItem } from '../shared/library'
import { addLibraryItem, deleteLibraryItem, listLibrary, updateLibraryItem } from './libraryStore'
import { migrate } from './migrations'

const database = (): DatabaseSync => {
  const db = new DatabaseSync(':memory:')
  migrate(db)
  return db
}

const chart: Omit<ChartSpec, 'symbol'> = {
  range: '5D',
  interval: 'minute',
  grouping: 'session',
  style: 'line',
  derived: [{ kind: 'sma', length: 20 }],
  across: ['median', 'mean']
}

const items: NewLibraryItem[] = [
  {
    kind: 'macro',
    name: 'MORNING',
    description: 'Open the day',
    params: [{ name: 'symbol', kind: 'symbol' }],
    steps: ['$1 C 5D OVER', '$1 OC']
  },
  { kind: 'chart', name: 'OPEN5', description: '', chart },
  {
    kind: 'layout',
    name: 'DESK',
    description: '',
    module: 'study',
    layout: DEFAULT_LAYOUTS['study:full']
  }
]

describe('library store', () => {
  it('gives back every kind of item as it was saved, sorted by name', () => {
    const db = database()
    for (const item of items) addLibraryItem(db, item)
    const listed = listLibrary(db)
    expect(listed.map((i) => i.name)).toEqual(['DESK', 'MORNING', 'OPEN5'])
    for (const item of items) {
      expect(listed.find((i) => i.name === item.name)).toMatchObject(item)
    }
  })

  it('updates in place, keeping the id and creation time, and deletes', () => {
    const db = database()
    const macro = items[0] as Extract<NewLibraryItem, { kind: 'macro' }>
    const [saved] = addLibraryItem(db, macro)
    const renamed = updateLibraryItem(db, saved.id, {
      ...macro,
      name: 'OPENING',
      steps: ['SPY']
    })
    expect(renamed).toEqual([
      expect.objectContaining({
        id: saved.id,
        name: 'OPENING',
        steps: ['SPY'],
        createdAt: saved.createdAt
      })
    ])
    expect(deleteLibraryItem(db, saved.id)).toEqual([])
  })
})
