import type { Account, Credentials, Environment, LinkState } from '../../shared/broker'
import { readAccounts } from './accounts'
import { defaultDeps, TastytradeClient, TastytradeError, type ClientDeps } from './client'

// Waits between attempts after the network or Tastytrade fails: 5 s, 15 s, 45 s, then every
// 5 minutes. Rejected credentials are never retried.
const RETRY_MS = [5_000, 15_000, 45_000, 300_000]

const OFF: LinkState = { state: 'off' }

export function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

// One signed-in Tastytrade connection: the client every read goes through, the accounts, and
// the session's state for the status bar and settings.
export class TastytradeSession {
  state: LinkState = OFF
  accounts: Account[] = []
  private client: TastytradeClient | null = null
  // Bumped on every connect, so an answer for older credentials is ignored.
  private generation = 0
  private attempt = 0
  private timer: NodeJS.Timeout | undefined

  constructor(
    readonly environment: Environment,
    private readonly userAgent: string,
    private readonly onChange: () => void,
    private readonly deps: ClientDeps = defaultDeps
  ) {}

  connect(credentials: Credentials | null): void {
    this.generation++
    clearTimeout(this.timer)
    this.attempt = 0
    this.client = credentials
      ? new TastytradeClient(credentials, this.environment, this.userAgent, this.deps)
      : null
    if (!this.client) {
      this.accounts = []
      this.set(OFF)
      return
    }
    void this.open(this.generation)
  }

  // Signs in and reads the accounts with credentials that are not in use yet.
  async verify(credentials: Credentials): Promise<string | null> {
    const client = new TastytradeClient(credentials, this.environment, this.userAgent, this.deps)
    try {
      const accounts = await readAccounts(client)
      return accounts.length ? null : 'Signed in, but Tastytrade lists no open accounts'
    } catch (error) {
      return describe(error)
    }
  }

  // Runs a read with the signed-in client. A refusal of the credentials ends the session until
  // the user enters new ones.
  async run<T>(read: (client: TastytradeClient) => Promise<T>): Promise<T> {
    const client = this.client
    if (!client || this.state.state !== 'connected') {
      throw new TastytradeError('Not connected to Tastytrade', 'unavailable')
    }
    const generation = this.generation
    try {
      return await read(client)
    } catch (error) {
      if (
        error instanceof TastytradeError &&
        error.kind === 'rejected' &&
        generation === this.generation
      ) {
        this.reject(error.message)
      }
      throw error
    }
  }

  private async open(generation: number): Promise<void> {
    const client = this.client!
    this.set(this.attempt === 0 ? { state: 'connecting' } : this.state)
    try {
      const accounts = await readAccounts(client)
      if (generation !== this.generation) return
      this.accounts = accounts
      this.attempt = 0
      this.set({ state: 'connected' })
    } catch (error) {
      if (generation !== this.generation) return
      if (error instanceof TastytradeError && error.kind !== 'unavailable') {
        this.reject(error.message)
        return
      }
      const wait = RETRY_MS[Math.min(this.attempt++, RETRY_MS.length - 1)]
      this.set({ state: 'retrying', message: describe(error) })
      this.timer = setTimeout(() => void this.open(generation), wait)
    }
  }

  private reject(message: string): void {
    this.generation++
    clearTimeout(this.timer)
    this.client = null
    this.accounts = []
    this.set({ state: 'rejected', message })
  }

  private set(state: LinkState): void {
    this.state = state
    this.onChange()
  }
}
