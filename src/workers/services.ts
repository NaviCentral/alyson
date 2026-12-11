import { execFile } from 'node:child_process'
import { rmSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'
import type { CheckName, CheckResult, ServiceRequest, ServiceResponse } from '../shared/checks'

const dataDir = process.argv[2]

// An API key in the environment would silently replace the subscription login.
const STRIPPED_ENV = new Set(['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDECODE'])

function checkSqlite(): string {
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

// The SDK would resolve this path itself, but inside a packaged app it points into app.asar,
// which cannot be executed. electron-builder unpacks the binary next to it.
function claudeExecutable(): string {
  const pkg = `@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}`
  const dir = dirname(require.resolve(`${pkg}/package.json`))
  const file = join(dir, process.platform === 'win32' ? 'claude.exe' : 'claude')
  return file.replace(`app.asar${sep}`, `app.asar.unpacked${sep}`)
}

async function checkClaudeBinary(): Promise<string> {
  const { stdout } = await promisify(execFile)(claudeExecutable(), ['--version'])
  return `Claude Code ${stdout.trim()}`
}

async function checkClaudeLogin(): Promise<string> {
  const { query } = await import('@anthropic-ai/claude-agent-sdk')
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !STRIPPED_ENV.has(key))
  )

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
      env,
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

const checks: Record<CheckName, () => string | Promise<string>> = {
  sqlite: checkSqlite,
  'claude-binary': checkClaudeBinary,
  'claude-login': checkClaudeLogin
}

async function run(name: CheckName): Promise<CheckResult> {
  const start = performance.now()
  try {
    const detail = await checks[name]()
    return { name, ok: true, detail, ms: Math.round(performance.now() - start) }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    return { name, ok: false, detail, ms: Math.round(performance.now() - start) }
  }
}

process.parentPort.on('message', async ({ data }: { data: ServiceRequest }) => {
  const response: ServiceResponse = { id: data.id, result: await run(data.check) }
  process.parentPort.postMessage(response)
})
