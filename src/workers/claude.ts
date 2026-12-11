import { dirname, join, sep } from 'node:path'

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
