import { execFile } from 'node:child_process'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'
import type { CheckName, CheckResult } from '../shared/checks'
import { claudeEnv, claudeExecutable } from './claude'

function checkSqlite(dataDir: string): string {
  const file = join(dataDir, 'self-check.db')
  const db = new DatabaseSync(file)
  try {
    db.exec('CREATE TABLE IF NOT EXISTS probe (value TEXT NOT NULL)')
    const stamp = new Date().toISOString()
    db.prepare('INSERT INTO probe (value) VALUES (?)').run(stamp)
    const row = db
      .prepare('SELECT value, sqlite_version() AS version FROM probe ORDER BY rowid DESC LIMIT 1')
      .get() as { value: string; version: string }
    if (row.value !== stamp) throw new Error('Value read back did not match the value written')
    return `SQLite ${row.version}, read and write in ${dataDir}`
  } finally {
    db.close()
    rmSync(file, { force: true })
  }
}

async function checkClaudeBinary(): Promise<string> {
  const { stdout } = await promisify(execFile)(claudeExecutable(), ['--version'])
  return `Claude Code ${stdout.trim()}`
}

async function checkClaudeLogin(dataDir: string): Promise<string> {
  const { query } = await import('@anthropic-ai/claude-agent-sdk')
  let auth = 'unknown'
  for await (const message of query({
    prompt: 'Reply with the single word: ready',
    options: {
      model: 'haiku',
      effort: 'low',
      maxTurns: 1,
      tools: [],
      settingSources: [],
      cwd: dataDir,
      env: claudeEnv(),
      pathToClaudeCodeExecutable: claudeExecutable()
    }
  })) {
    if (message.type === 'system' && message.subtype === 'init') auth = message.apiKeySource
    if (message.type === 'result') {
      if (message.subtype !== 'success' || message.is_error) {
        throw new Error(`Claude returned ${message.subtype}`)
      }
      const login = auth === 'none' ? 'subscription login' : `key source ${auth}`
      return `Replied "${message.result.trim()}" using ${login}`
    }
  }
  throw new Error('Claude ended without a result')
}

const checks: Record<CheckName, (dataDir: string) => string | Promise<string>> = {
  sqlite: checkSqlite,
  'claude-binary': checkClaudeBinary,
  'claude-login': checkClaudeLogin
}

export async function runCheck(name: CheckName, dataDir: string): Promise<CheckResult> {
  const start = performance.now()
  try {
    const detail = await checks[name](dataDir)
    return { name, ok: true, detail, ms: Math.round(performance.now() - start) }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    return { name, ok: false, detail, ms: Math.round(performance.now() - start) }
  }
}
