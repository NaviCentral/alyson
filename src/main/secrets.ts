import { app, safeStorage } from 'electron'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

// Keys are kept out of the SQLite database so that a database export can never carry one.
// Each value is encrypted with a key held by the OS keychain (safeStorage), so the file is
// useless on another machine or account; credentials are per machine.

export type SecretName = 'massive' | 'tastytrade'

const file = (): string => join(app.getPath('userData'), 'secrets.json')

async function load(): Promise<Partial<Record<SecretName, string>>> {
  try {
    return JSON.parse(await readFile(file(), 'utf8'))
  } catch {
    return {}
  }
}

// Reads and writes one at a time, so two saves cannot interleave and lose one of them.
let queue: Promise<unknown> = Promise.resolve()
function serial<T>(task: () => Promise<T>): Promise<T> {
  const next = queue.then(task, task)
  queue = next.catch(() => {})
  return next
}

async function store(secrets: Partial<Record<SecretName, string>>): Promise<void> {
  const temporary = `${file()}.tmp`
  await writeFile(temporary, JSON.stringify(secrets, null, 2), { mode: 0o600 })
  await rename(temporary, file())
}

// null if the secret is missing or cannot be decrypted on this machine.
export function readSecret(name: SecretName): Promise<string | null> {
  return serial(async () => {
    const secrets = await load()
    const stored = secrets[name]
    if (!stored) return null
    try {
      const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(
        Buffer.from(stored, 'base64')
      )
      // The keychain's key was rotated; store the value under the new one.
      if (shouldReEncrypt) {
        secrets[name] = (await safeStorage.encryptStringAsync(result)).toString('base64')
        await store(secrets)
      }
      return result
    } catch {
      return null
    }
  })
}

// null removes the secret.
export function writeSecret(name: SecretName, value: string | null): Promise<void> {
  return serial(async () => {
    const secrets = await load()
    if (value === null) {
      delete secrets[name]
    } else {
      if (!(await safeStorage.isAsyncEncryptionAvailable())) {
        throw new Error('This computer offers no secure storage, so the key was not saved')
      }
      secrets[name] = (await safeStorage.encryptStringAsync(value)).toString('base64')
    }
    await store(secrets)
  })
}
