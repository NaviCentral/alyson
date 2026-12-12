import { dirname, join, sep } from 'node:path'
import type { Options } from '@anthropic-ai/claude-agent-sdk'

// An API key in the environment would silently replace the subscription login.
const STRIPPED_ENV = new Set(['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDECODE'])

export function claudeEnv(): Record<string, string | undefined> {
  return Object.fromEntries(Object.entries(process.env).filter(([key]) => !STRIPPED_ENV.has(key)))
}

// The SDK would resolve this path itself, but inside a packaged app it points into app.asar,
// which cannot be executed. electron-builder unpacks the binary next to it.
export function claudeExecutable(): string {
  const pkg = `@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}`
  const dir = dirname(require.resolve(`${pkg}/package.json`))
  const file = join(dir, process.platform === 'win32' ? 'claude.exe' : 'claude')
  return file.replace(`app.asar${sep}`, `app.asar.unpacked${sep}`)
}

// What every query in the app shares: the bundled binary, the subscription login, the app's
// data directory as its working directory, and none of the machine's Claude Code settings,
// hooks or project files. Callers choose the model, tools and everything else.
export function agentBase(
  dataDir: string
): Pick<Options, 'cwd' | 'env' | 'pathToClaudeCodeExecutable' | 'settingSources'> {
  return {
    cwd: dataDir,
    env: claudeEnv(),
    pathToClaudeCodeExecutable: claudeExecutable(),
    settingSources: []
  }
}
