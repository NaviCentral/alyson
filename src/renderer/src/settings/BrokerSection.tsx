import { useState } from 'react'
import { describeLink, useBrokerStatus } from '../broker/status'
import { registerSettingsSection } from './sections'
import './DataSection.css'

export function BrokerSection(): React.JSX.Element {
  const status = useBrokerStatus()
  const [secret, setSecret] = useState('')
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  const session = status?.session
  const signedIn = session !== undefined && session.state !== 'off'

  // The credentials are never read back: the fields only ever hold what is being typed.
  const save = (credentials: { clientSecret: string; refreshToken: string } | null): void => {
    setBusy(true)
    setNote(credentials ? 'Checking with Tastytrade…' : null)
    window.api.broker
      .setCredentials(credentials)
      .then((result) => {
        if (result.error) {
          setNote(result.error)
        } else {
          setSecret('')
          setToken('')
          setNote(credentials ? 'Saved. Tastytrade accepted them.' : 'Signed out and removed.')
        }
      })
      .catch((error: Error) => setNote(error.message))
      .finally(() => setBusy(false))
  }

  return (
    <div className="data-section">
      <section>
        <h3>Tastytrade</h3>
        <p className="data-muted">
          Live quotes, intraday bars, option chains and your accounts and positions, read from your
          Tastytrade account. Alyson only reads: the OAuth client you create for it should have the{' '}
          <strong>read</strong> scope and nothing else, so it cannot place orders.
        </p>
        <div className="data-key-state">
          <span>Connection</span>
          <strong className={session?.state === 'connected' ? 'set' : 'unset'}>
            {session ? describeLink(session) : '…'}
          </strong>
        </div>
        {status && status.accounts.length > 0 && (
          <ul className="broker-accounts">
            {status.accounts.map((account) => (
              <li key={account.number}>
                <strong>{account.name}</strong>
                <span className="num">••••{account.suffix}</span>
                <span className="data-muted">
                  {account.type}
                  {account.margin ? ', margin' : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
        <form
          className="data-key-form broker-form"
          onSubmit={(e) => {
            e.preventDefault()
            if (secret.trim() && token.trim()) {
              save({ clientSecret: secret, refreshToken: token })
            }
          }}
        >
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            aria-label="Tastytrade client secret"
            placeholder="Client secret"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
          />
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            aria-label="Tastytrade refresh token"
            placeholder="Refresh token"
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
          <div className="broker-buttons">
            <button type="submit" disabled={busy || !secret.trim() || !token.trim()}>
              {signedIn ? 'Replace' : 'Connect'}
            </button>
            {signedIn && (
              <button type="button" className="danger" disabled={busy} onClick={() => save(null)}>
                Sign out
              </button>
            )}
          </div>
        </form>
        {note && <p className="data-note">{note}</p>}
        <p className="data-muted">
          On{' '}
          <a href="https://my.tastytrade.com" target="_blank" rel="noreferrer">
            my.tastytrade.com
          </a>
          , open Manage → My Profile → API → OAuth Applications. Create a client with only the read
          scope, then Create Grant to get its refresh token; the client secret is shown once, when
          the client is created. Two-factor sign-in must be on. Both stay on this computer,
          encrypted with its keychain, and are never part of a database export.
        </p>
      </section>
    </div>
  )
}

registerSettingsSection({ id: 'brokers', title: 'Brokers', order: 40, Component: BrokerSection })
