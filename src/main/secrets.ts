import { app, safeStorage } from 'electron'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Keys are kept out of the SQLite database so that a database export can never carry one.
// Each value is encrypted with a key held by the OS keychain (safeStorage), so the file is
// useless on another machine or account; credentials are per machine.

export type SecretName = 'massive'

const file = (): string => join(app.getPath('userData'), 'secrets.json')

function load(): Partial<Record<SecretName, string>> {
  try {
    return JSON.parse(readFileSync(file(), 'utf8'))
  } catch {
    return {}
  }
}

// null if the secret is missing or cannot be decrypted on this machine.
export function readSecret(name: SecretName): string | null {
  const stored = load()[name]
  if (!stored) return null
  try {
    return safeStorage.decryptString(Buffer.from(stored, 'base64'))
  } catch {
    return null
  }
}

// null removes the secret.
export function writeSecret(name: SecretName, value: string | null): void {
  const secrets = load()
  if (value === null) {
    delete secrets[name]
  } else {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('This computer offers no secure storage, so the key was not saved')
    }
    secrets[name] = safeStorage.encryptString(value).toString('base64')
  }
  const temporary = `${file()}.tmp`
  writeFileSync(temporary, JSON.stringify(secrets, null, 2), { mode: 0o600 })
  renameSync(temporary, file())
}
