import { useEffect, useRef } from 'react'
import { COMMANDS, FOCUS, GRAMMAR, parse, type CommandSpec } from '../../../shared/commands'
import './command.css'

const ENTRIES: CommandSpec[] = [FOCUS, ...COMMANDS]

const KEYS: { keys: string[]; does: string }[] = [
  { keys: ['A', '…', 'Z'], does: 'Typing anywhere starts a command' },
  { keys: ['Enter'], does: 'Run the command' },
  { keys: ['Tab'], does: 'Accept a suggestion (or →)' },
  { keys: ['↑', '↓'], does: 'Earlier commands, or move through suggestions' },
  { keys: ['Esc'], does: 'Clear the bar, then leave it' },
  { keys: ['Ctrl', '`'], does: 'Show or hide the bar' }
]

const outcome = (example: string): string => {
  const result = parse(example)
  return result.ok ? result.command.describe(result.symbol, result.args) : result.error
}

function Codes({ command }: { command: CommandSpec }): React.JSX.Element {
  const [code, ...aliases] = command.codes
  return (
    <div className="help-codes">
      {command.takesSymbol && <span className="help-slot">{code ? 'SYM' : 'SYMBOL'}</span>}
      {code && <code className="help-code">{code}</code>}
      {aliases.length > 0 && <span className="help-aliases">{aliases.join(' ')}</span>}
    </div>
  )
}

function Args({ command }: { command: CommandSpec }): React.JSX.Element {
  if (!command.args.length) return <span className="help-none">None</span>
  return (
    <div className="help-args">
      {command.args.map((arg) => (
        <div key={arg.name} className="help-arg">
          <span className="help-arg-name">
            {arg.name}
            {!arg.required && <em> optional</em>}
          </span>
          <span className="help-values">
            {arg.values.map((v) => (
              <code key={v.token} title={v.about}>
                {v.token}
                {v.aliases && <small> {v.aliases.join(' ')}</small>}
              </code>
            ))}
          </span>
        </div>
      ))}
    </div>
  )
}

export function HelpSheet({ onClose }: { onClose: () => void }): React.JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
    bodyRef.current?.focus()
  }, [])

  return (
    <dialog
      ref={dialogRef}
      className="help-sheet"
      aria-labelledby="help-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close()
      }}
    >
      <div className="help-frame">
        <header className="help-head">
          <div>
            <h2 id="help-title">
              <span className="cmd-prompt" aria-hidden="true">
                ›
              </span>
              Commands
            </h2>
            <p>Type into the bar at the bottom of the window, then press Enter.</p>
          </div>
          <button type="button" className="help-close" onClick={() => dialogRef.current?.close()}>
            <kbd>Esc</kbd>
            Close
          </button>
        </header>
        <div className="help-body" ref={bodyRef} tabIndex={-1}>
          <table className="help-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>What it does</th>
                <th>Arguments</th>
                <th>Example</th>
              </tr>
            </thead>
            <tbody>
              {ENTRIES.map((command) => (
                <tr key={command.id}>
                  <td>
                    <Codes command={command} />
                  </td>
                  <td className="help-summary">{command.summary}</td>
                  <td>
                    <Args command={command} />
                  </td>
                  <td>
                    <code className="help-example">{command.example}</code>
                    <span className="help-outcome">{outcome(command.example)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <aside className="help-side">
            <section>
              <h3>Grammar</h3>
              <dl className="help-rules">
                {GRAMMAR.map((g) => (
                  <div key={g.example}>
                    <dt>{g.rule}</dt>
                    <dd>
                      <code className="help-example">{g.example}</code>
                      <span className="help-outcome">{outcome(g.example)}</span>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
            <section>
              <h3>Keys</h3>
              <dl className="help-keys">
                {KEYS.map((k) => (
                  <div key={k.does}>
                    <dt>
                      {k.keys.map((key) => (
                        <kbd key={key}>{key}</kbd>
                      ))}
                    </dt>
                    <dd>{k.does}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </aside>
        </div>
      </div>
    </dialog>
  )
}
