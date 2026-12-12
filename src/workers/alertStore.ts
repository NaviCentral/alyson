import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type {
  AlertFiring,
  AlertLogEntry,
  AlertRule,
  AlertRuleChanges,
  NewAlertRule
} from '../shared/alerts'

// Every change returns all the rules as they are after it, so the main process never hands the
// broker a list read before a later change.

interface RuleRow {
  id: string
  symbol: string
  condition: AlertRule['condition']
  level: number
  price: AlertRule['price']
  once: number
  active: number
  created_at: number
  note: string | null
}

interface LogRow {
  id: number
  rule_id: string
  symbol: string
  condition: AlertRule['condition']
  level: number
  price: number
  fired_at: number
}

const toRule = (row: RuleRow): AlertRule => ({
  id: row.id,
  symbol: row.symbol,
  condition: row.condition,
  level: row.level,
  price: row.price,
  once: row.once === 1,
  active: row.active === 1,
  createdAt: row.created_at,
  ...(row.note !== null && { note: row.note })
})

const toEntry = (row: LogRow): AlertLogEntry => ({
  id: row.id,
  ruleId: row.rule_id,
  symbol: row.symbol,
  condition: row.condition,
  level: row.level,
  price: row.price,
  at: row.fired_at
})

// Newest first, so a rule just added is at the top and switching one off does not move it.
export function listAlertRules(db: DatabaseSync): AlertRule[] {
  const rows = db.prepare('SELECT * FROM alert_rules ORDER BY created_at DESC, rowid DESC').all()
  return (rows as unknown as RuleRow[]).map(toRule)
}

export function addAlertRule(db: DatabaseSync, rule: NewAlertRule): AlertRule[] {
  db.prepare(
    `INSERT INTO alert_rules (id, symbol, condition, level, price, once, active, created_at, note)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(
    randomUUID(),
    rule.symbol,
    rule.condition,
    rule.level,
    rule.price,
    rule.once ? 1 : 0,
    Date.now(),
    rule.note ?? null
  )
  return listAlertRules(db)
}

// Column names come from this list only, never from the caller.
const CHANGEABLE = ['condition', 'level', 'price', 'once', 'active', 'note'] as const

export function updateAlertRule(
  db: DatabaseSync,
  id: string,
  changes: AlertRuleChanges
): AlertRule[] {
  const columns = CHANGEABLE.filter((c) => changes[c] !== undefined)
  if (columns.length) {
    const values = columns.map((c) => {
      const value = changes[c]!
      return typeof value === 'boolean' ? (value ? 1 : 0) : value
    })
    db.prepare(
      `UPDATE alert_rules SET ${columns.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`
    ).run(...values, id)
  }
  return listAlertRules(db)
}

export function deleteAlertRule(db: DatabaseSync, id: string): AlertRule[] {
  db.prepare('DELETE FROM alert_rules WHERE id = ?').run(id)
  return listAlertRules(db)
}

export function logAlert(db: DatabaseSync, firing: AlertFiring): AlertLogEntry {
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO alert_log (rule_id, symbol, condition, level, price, fired_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(firing.ruleId, firing.symbol, firing.condition, firing.level, firing.price, firing.at)
  return { id: Number(lastInsertRowid), ...firing }
}

// Newest first.
export function alertLog(db: DatabaseSync, limit: number): AlertLogEntry[] {
  const rows = db.prepare('SELECT * FROM alert_log ORDER BY id DESC LIMIT ?').all(limit)
  return (rows as unknown as LogRow[]).map(toEntry)
}
