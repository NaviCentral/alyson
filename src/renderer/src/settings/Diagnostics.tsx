import { useCallback, useEffect, useState } from 'react'
import { CHECK_NAMES, type CheckName, type CheckResult } from '../../../shared/checks'

const LABELS: Record<CheckName, string> = {
  sqlite: 'Local database',
  'claude-binary': 'Claude Code runtime',
  'claude-login': 'Claude subscription login'
}

// The login check sends a prompt, so it only runs when asked.
const AUTO_CHECKS: CheckName[] = ['sqlite', 'claude-binary']

type Entry = CheckResult | 'running' | undefined

function stateOf(entry: Entry): string {
  if (!entry) return 'idle'
  if (entry === 'running') return 'running'
  return entry.ok ? 'ok' : 'fail'
}

const STATE_TEXT: Record<string, string> = {
  idle: 'Not run',
  running: 'Checking…',
  ok: 'Working',
  fail: 'Failed'
}

export function Diagnostics(): React.JSX.Element {
  const [results, setResults] = useState<Partial<Record<CheckName, Entry>>>(() =>
    Object.fromEntries(AUTO_CHECKS.map((name) => [name, 'running']))
  )

  const execute = useCallback((name: CheckName) => {
    window.api.runCheck(name).then((result) => setResults((r) => ({ ...r, [name]: result })))
  }, [])

  useEffect(() => AUTO_CHECKS.forEach(execute), [execute])

  const run = (name: CheckName): void => {
    setResults((r) => ({ ...r, [name]: 'running' }))
    execute(name)
  }

  return (
    <fieldset className="setting">
      <legend>Foundation checks</legend>
      <ul className="checks">
        {CHECK_NAMES.map((name) => {
          const entry = results[name]
          const state = stateOf(entry)
          return (
            <li key={name} className={`check ${state}`}>
              <span className="check-led" aria-hidden="true" />
              <span className="check-label">
                <strong>{LABELS[name]}</strong>
                <span>
                  {typeof entry === 'object'
                    ? `${entry.detail} (${entry.ms} ms)`
                    : name === 'claude-login' &&
                      'Sends one short prompt using the subscription, so it runs only when asked'}
                </span>
              </span>
              <span className="check-state">{STATE_TEXT[state]}</span>
              <button
                className="setting-button"
                onClick={() => run(name)}
                disabled={state === 'running'}
              >
                Run
              </button>
            </li>
          )
        })}
      </ul>
    </fieldset>
  )
}
