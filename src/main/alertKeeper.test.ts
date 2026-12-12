import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import type { AlertLogEntry, AlertRule } from '../shared/alerts'
import {
  addAlertRule,
  alertLog,
  deleteAlertRule,
  listAlertRules,
  logAlert,
  updateAlertRule
} from '../workers/alertStore'
import { migrate } from '../workers/migrations'
import { AlertKeeper } from './alertKeeper'

// The keeper over the real alert tables in a database in memory, recording what it sends out.
function setup(): {
  keeper: AlertKeeper
  db: DatabaseSync
  watched: AlertRule[][]
  notes: Array<{ title: string; body: string }>
  fired: AlertLogEntry[]
} {
  const db = new DatabaseSync(':memory:')
  migrate(db)
  const watched: AlertRule[][] = []
  const notes: Array<{ title: string; body: string }> = []
  const fired: AlertLogEntry[] = []
  const keeper = new AlertKeeper(
    {
      rules: async () => listAlertRules(db),
      add: async (rule) => addAlertRule(db, rule),
      update: async (id, changes) => updateAlertRule(db, id, changes),
      remove: async (id) => deleteAlertRule(db, id),
      log: async (firing) => logAlert(db, firing)
    },
    {
      watch: (active) => watched.push(active),
      rules: () => {},
      notify: (title, body) => notes.push({ title, body }),
      fired: (entry) => fired.push(entry)
    }
  )
  return { keeper, db, watched, notes, fired }
}

// 10:42:17 in New York, in winter.
const AT = Date.parse('2026-12-11T15:42:17Z')

const spy = { symbol: 'spy', condition: 'above', level: 600, price: 'last', once: true }

describe('AlertKeeper', () => {
  it('switches a one-time rule off when it fires, and logs and announces the firing', async () => {
    const { keeper, db, watched, notes, fired } = setup()
    expect(await keeper.add(spy)).toBeNull()
    const [rule] = keeper.rules
    expect(rule).toMatchObject({ symbol: 'SPY', active: true, once: true })
    expect(watched.at(-1)).toEqual([rule])

    const firing = { ruleId: rule.id, symbol: 'SPY', condition: 'above' as const, level: 600 }
    await keeper.fired({ ...firing, price: 600.05, at: AT })

    expect(notes).toEqual([{ title: 'SPY above 600.00', body: 'Last 600.05 at 10:42:17 ET' }])
    expect(listAlertRules(db)).toMatchObject([{ id: rule.id, active: false }])
    expect(watched.at(-1)).toEqual([])
    expect(alertLog(db, 10)).toEqual([{ id: fired[0].id, ...firing, price: 600.05, at: AT }])
    expect(fired).toHaveLength(1)
  })

  it('keeps a repeating rule on, and ignores firings of rules switched off or deleted', async () => {
    const { keeper, db, notes } = setup()
    await keeper.add({ ...spy, price: 'mid', once: false })
    const [rule] = keeper.rules
    const firing = { ruleId: rule.id, symbol: 'SPY', condition: 'above' as const, level: 600 }

    await keeper.fired({ ...firing, price: 600, at: AT })
    expect(notes.at(-1)?.body).toBe('Mid 600.00 at 10:42:17 ET')
    expect(listAlertRules(db)).toMatchObject([{ active: true }])

    await keeper.update(rule.id, { active: false })
    await keeper.fired({ ...firing, price: 600.5, at: AT })
    await keeper.remove(rule.id)
    await keeper.fired({ ...firing, price: 601, at: AT })
    expect(notes).toHaveLength(1)
    expect(alertLog(db, 10)).toHaveLength(1)
  })

  it('refuses malformed rules and changes from a window', async () => {
    const { keeper, db } = setup()
    for (const bad of [
      null,
      { ...spy, symbol: 'SPY; DROP' },
      { ...spy, symbol: '' },
      { ...spy, condition: 'sideways' },
      { ...spy, level: -1 },
      { ...spy, level: 0 },
      { ...spy, level: Number.NaN },
      { ...spy, level: '600' },
      { ...spy, price: 'close' },
      { ...spy, once: 'yes' }
    ]) {
      expect(await keeper.add(bad)).toEqual(expect.any(String))
    }
    expect(listAlertRules(db)).toEqual([])

    await keeper.add(spy)
    const [rule] = keeper.rules
    await expect(keeper.update(rule.id, { level: -5 })).rejects.toThrow()
    await expect(keeper.update(rule.id, { symbol: 'QQQ' })).rejects.toThrow()
    await expect(keeper.update(rule.id, {})).rejects.toThrow()
    await keeper.update(rule.id, { level: 605.5, condition: 'below', once: false })
    expect(listAlertRules(db)).toMatchObject([
      { symbol: 'SPY', level: 605.5, condition: 'below', once: false, active: true }
    ])
  })
})
