import { useCallback, useEffect, useState } from 'react'
import { CHECK_NAMES, type CheckName, type CheckResult } from '../../shared/checks'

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

function App(): React.JSX.Element {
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
    <main className="checks">
      <h1>Alyson</h1>
      <p className="subtitle">Foundation checks</p>
      <ul>
        {CHECK_NAMES.map((name) => {
          const entry = results[name]
          const state = stateOf(entry)
          return (
            <li key={name} className={state}>
              <span className="label">{LABELS[name]}</span>
              <span className="detail">
                {typeof entry === 'object' ? `${entry.detail} (${entry.ms} ms)` : state}
              </span>
              <button onClick={() => run(name)} disabled={state === 'running'}>
                Run
              </button>
            </li>
          )
        })}
      </ul>
    </main>
  )
}

export default App
