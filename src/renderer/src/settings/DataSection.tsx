import { useEffect, useState } from 'react'
import type { MassiveKeyStatus } from '../../../shared/market'
import { registerSettingsSection } from './sections'
import './DataSection.css'

// The attribution notice from Lightweight Charts' NOTICE file, which its licence asks us to show
// with a link to TradingView. The chart's own logo is turned off in favour of this.
const CHARTS_NOTICE = 'TradingView Lightweight Charts™ Copyright (c) 2025 TradingView, Inc.'

export function DataSection(): React.JSX.Element {
  const [status, setStatus] = useState<MassiveKeyStatus | null>(null)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  useEffect(() => {
    window.api.market.keyStatus().then(setStatus)
  }, [])

  // The key is never read back: the field only ever holds what is being typed.
  const save = (key: string | null): void => {
    setBusy(true)
    window.api.market
      .setKey(key)
      .then((next) => {
        setStatus(next)
        if (next.error) {
          setNote(next.error)
        } else {
          setDraft('')
          setNote(key ? 'Saved. Daily bars load in the background.' : 'Key removed.')
        }
      })
      .finally(() => setBusy(false))
  }

  return (
    <div className="data-section">
      <section>
        <h3>Massive</h3>
        <p className="data-muted">
          Daily price history. The free Stocks Basic plan allows five requests a minute and two
          years of history, and each day&apos;s bars arrive after 8:15 p.m. Eastern.
        </p>
        <div className="data-key-state">
          <span>API key</span>
          <strong className={status?.set ? 'set' : 'unset'}>
            {status === null ? '…' : status.set ? 'Set' : 'Not set'}
          </strong>
          {status?.set && (
            <span className="data-muted">Encrypted with this computer&apos;s keychain</span>
          )}
        </div>
        <form
          className="data-key-form"
          onSubmit={(e) => {
            e.preventDefault()
            if (draft.trim()) save(draft)
          }}
        >
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            aria-label="Massive API key"
            placeholder={
              status?.set ? 'Paste a new key to replace it' : 'Paste your Massive API key'
            }
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button type="submit" disabled={busy || !draft.trim()}>
            {status?.set ? 'Replace' : 'Save'}
          </button>
          {status?.set && (
            <button type="button" className="danger" disabled={busy} onClick={() => save(null)}>
              Remove
            </button>
          )}
        </form>
        {note && <p className="data-note">{note}</p>}
        <p className="data-muted">
          Keys are listed on your{' '}
          <a href="https://massive.com/dashboard/keys" target="_blank" rel="noreferrer">
            Massive dashboard
          </a>
          . The key stays on this computer and is never part of a database export.
        </p>
      </section>
      <section>
        <h3>Charts</h3>
        <p className="data-muted">
          {CHARTS_NOTICE}{' '}
          <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">
            tradingview.com
          </a>
        </p>
      </section>
    </div>
  )
}

registerSettingsSection({ id: 'data', title: 'Data', order: 30, Component: DataSection })
