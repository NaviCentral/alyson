import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { libraryNameProblem, macroFromCommands, splitSteps } from '../../../shared/commands'
import { removeParam } from '../../../shared/editing'
import {
  KIND_NAMES,
  MAX_DESCRIPTION,
  MAX_PARAMS,
  type LibraryItem,
  type LibraryKind,
  type MacroParam,
  type NewLibraryItem
} from '../../../shared/library'
import { runTyped } from '../command/runTyped'
import { EmptyState } from '../components/EmptyState'
import { PanelHeader } from '../layout/PanelHeader'
import { openInBuilder } from '../library/builderDraft'
import { CloseIcon, Segmented, StatusLine, type Status } from '../library/controls'
import { describeChart, describeLayout } from '../library/describe'
import { useWindow } from '../store'
import { useLibrary } from '../useLibrary'
import './LibraryPanel.css'

const SECTIONS: { kind: LibraryKind; title: string }[] = [
  { kind: 'macro', title: 'Macros' },
  { kind: 'chart', title: 'Chart templates' },
  { kind: 'layout', title: 'Layout templates' }
]

// How many recent commands the history picker offers.
const PICK_FROM = 50

const LIBRARY_ICON = <path d="M4 4h4v16H4zM9.5 4h4v16h-4zM15 5.2l3.7-1 3.3 14.6-3.7 1z" />

const failed = (e: Error): Status => ({ kind: 'error', text: e.message })

// Runs input as the command bar does, and reports what it did or why it could not. A run from
// here is not typed, so it stays out of the command history.
function runHere(input: string, report: (status: Status) => void): void {
  const result = runTyped(input, [], (error) => report({ kind: 'error', text: error }))
  report(
    'error' in result
      ? { kind: 'error', text: result.error }
      : { kind: 'done', text: result.done[0] ?? '' }
  )
}

// What to type to run the item, with a blank symbol taken from the focused one; a Status if a
// value is missing. Every parameter is given, so none takes the place of one left blank.
function inputFor(item: LibraryItem, args: string[], focused: string | null): string | Status {
  // expandMacro marks symbols with its own $, and a template's symbol needs none.
  const given = (i: number): string => args[i]?.trim().toUpperCase().replace(/^\$/, '') ?? ''
  if (item.kind !== 'macro') return [item.name, given(0)].filter(Boolean).join(' ')
  const values: string[] = []
  for (const [i, param] of item.params.entries()) {
    const value = given(i) || (param.kind === 'symbol' ? (focused ?? '') : '')
    if (!value) return { kind: 'error', text: `${item.name} needs a ${param.name}` }
    values.push(value)
  }
  return [item.name, ...values].join(' ')
}

function Summary({ item }: { item: LibraryItem }): React.JSX.Element {
  switch (item.kind) {
    case 'macro':
      return (
        <div className="lib-summary">
          <ol className="lib-steps num">
            {item.steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
          {item.params.length > 0 && (
            <p className="lib-params-line">
              {item.params.map((p, i) => (
                <span key={i}>
                  <code className="num">${i + 1}</code> {p.name}
                  {p.kind === 'value' ? ' (a value)' : ''}
                </span>
              ))}
            </p>
          )}
        </div>
      )
    case 'chart':
      return <p className="lib-summary">{describeChart(item.chart)}</p>
    case 'layout':
      return <p className="lib-summary">{describeLayout(item.module, item.layout)}</p>
  }
}

function EditItem({ item, onClose }: { item: LibraryItem; onClose(): void }): React.JSX.Element {
  const [name, setName] = useState(item.name)
  const [description, setDescription] = useState(item.description)
  const [steps, setSteps] = useState(item.kind === 'macro' ? item.steps.join('\n') : '')
  const [params, setParams] = useState<MacroParam[]>(item.kind === 'macro' ? item.params : [])
  const [status, setStatus] = useState<Status | null>(null)

  const edited = (): NewLibraryItem => {
    const common = { name: name.trim(), description: description.trim() }
    switch (item.kind) {
      case 'macro':
        return {
          kind: 'macro',
          ...common,
          params: params.map((p) => ({ name: p.name.trim() || p.kind, kind: p.kind })),
          steps: steps.split('\n').flatMap(splitSteps)
        }
      case 'chart':
        return { kind: 'chart', ...common, chart: item.chart }
      case 'layout':
        return { kind: 'layout', ...common, module: item.module, layout: item.layout }
    }
  }

  const save = (e: FormEvent): void => {
    e.preventDefault()
    window.api.library
      .update(item.id, edited())
      .then((reason) => (reason ? setStatus({ kind: 'error', text: reason }) : onClose()))
      .catch((e: Error) => setStatus(failed(e)))
  }

  const setParam = (i: number, change: Partial<MacroParam>): void =>
    setParams(params.map((p, j) => (j === i ? { ...p, ...change } : p)))

  const removeAt = (i: number): void => {
    const renumbered = removeParam(steps.split('\n'), i)
    if (typeof renumbered === 'string') {
      setStatus({ kind: 'error', text: renumbered })
      return
    }
    setSteps(renumbered.join('\n'))
    setParams(params.filter((_, j) => j !== i))
    setStatus(null)
  }

  const addParam = (): void =>
    setParams([
      ...params,
      params.some((p) => p.kind === 'symbol')
        ? { name: 'value', kind: 'value' }
        : { name: 'symbol', kind: 'symbol' }
    ])

  return (
    <form
      className="lib-edit"
      onSubmit={save}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          onClose()
        }
      }}
    >
      <div className="lib-edit-row">
        <label className="lib-field lib-field-name">
          <span className="lib-label">Name</span>
          <input
            className="lib-input code"
            value={name}
            maxLength={16}
            spellCheck={false}
            autoComplete="off"
            autoFocus
            onChange={(e) => setName(e.target.value.toUpperCase())}
          />
        </label>
        <span className="lib-kind">{KIND_NAMES[item.kind]}</span>
      </div>
      <label className="lib-field">
        <span className="lib-label">Description</span>
        <input
          className="lib-input"
          value={description}
          maxLength={MAX_DESCRIPTION}
          placeholder="What it is for"
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      {item.kind === 'macro' && (
        <>
          <label className="lib-field">
            <span className="lib-label">Steps, one command per line</span>
            <textarea
              className="lib-input code"
              value={steps}
              rows={Math.min(8, Math.max(2, steps.split('\n').length))}
              spellCheck={false}
              onChange={(e) => setSteps(e.target.value)}
            />
          </label>
          <div className="lib-field">
            <span className="lib-label">Parameters</span>
            {params.length === 0 && <p className="lib-hint">None: the steps run as written.</p>}
            {params.map((p, i) => (
              <div className="lib-param" key={i}>
                <code className="lib-param-ref num">${i + 1}</code>
                <input
                  className="lib-input"
                  aria-label={`Name of $${i + 1}`}
                  value={p.name}
                  maxLength={40}
                  onChange={(e) => setParam(i, { name: e.target.value })}
                />
                <Segmented<MacroParam['kind']>
                  label={`Kind of $${i + 1}`}
                  options={[
                    {
                      value: 'symbol',
                      label: 'Symbol',
                      title: 'Left blank, it takes the focused symbol'
                    },
                    { value: 'value', label: 'Value', title: 'A price or other word, always given' }
                  ]}
                  value={p.kind}
                  onChange={(kind) => setParam(i, { kind })}
                />
                <button
                  type="button"
                  className="lib-icon-button"
                  aria-label={`Remove $${i + 1}`}
                  title={`Remove $${i + 1}`}
                  onClick={() => removeAt(i)}
                >
                  <CloseIcon />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="lib-button quiet lib-add"
              disabled={params.length >= MAX_PARAMS}
              onClick={addParam}
            >
              Add parameter
            </button>
          </div>
        </>
      )}
      {item.kind === 'chart' && (
        <p className="lib-hint">
          {describeChart(item.chart)}. Open it in the builder to change the chart.
        </p>
      )}
      <div className="lib-actions">
        <button type="submit" className="lib-button primary">
          Save
        </button>
        <button type="button" className="lib-button quiet" onClick={onClose}>
          Cancel
        </button>
      </div>
      <StatusLine
        status={status}
        hint={item.kind === 'macro' ? 'Write $1 in a step for the first parameter.' : undefined}
      />
    </form>
  )
}

function ItemCard({
  item,
  focused,
  editing,
  onEdit,
  onDone
}: {
  item: LibraryItem
  focused: string | null
  editing: boolean
  onEdit(): void
  onDone(): void
}): React.JSX.Element {
  const [args, setArgs] = useState<string[]>([])
  const [confirming, setConfirming] = useState(false)
  const [status, setStatus] = useState<Status | null>(null)

  if (editing) {
    return (
      <li className="lib-item editing">
        <EditItem item={item} onClose={onDone} />
      </li>
    )
  }

  // A template takes a symbol too, and follows the focused one without.
  const fields: MacroParam[] =
    item.kind === 'macro' ? item.params : [{ name: 'symbol', kind: 'symbol' }]

  const run = (e: FormEvent): void => {
    e.preventDefault()
    const input = inputFor(item, args, focused)
    if (typeof input === 'string') runHere(input, setStatus)
    else setStatus(input)
  }

  const remove = (): void =>
    void window.api.library.remove(item.id).catch((e: Error) => setStatus(failed(e)))

  return (
    <li className="lib-item">
      <div className="lib-item-head">
        <span className="lib-name">{item.name}</span>
        <span className="lib-kind">{KIND_NAMES[item.kind]}</span>
        <span className="lib-item-tools">
          <button type="button" className="lib-button quiet" onClick={onEdit}>
            Edit
          </button>
          <button
            type="button"
            className="lib-button quiet danger"
            aria-expanded={confirming}
            onClick={() => setConfirming(true)}
          >
            Delete
          </button>
        </span>
      </div>
      {confirming && (
        <div className="lib-confirm" role="group" aria-label={`Delete ${item.name}`}>
          <span>Delete {item.name} from the Library?</span>
          <button type="button" className="lib-button danger" autoFocus onClick={remove}>
            Delete
          </button>
          <button type="button" className="lib-button quiet" onClick={() => setConfirming(false)}>
            Keep
          </button>
        </div>
      )}
      {item.description && <p className="lib-desc">{item.description}</p>}
      <Summary item={item} />
      <form className="lib-run" onSubmit={run}>
        {fields.map((p, i) => (
          <input
            key={i}
            className="lib-input code lib-arg"
            aria-label={`${item.name} ${p.name}`}
            title={p.kind === 'symbol' ? `${p.name}, or the focused symbol` : p.name}
            placeholder={p.kind === 'symbol' ? (focused ?? p.name) : p.name}
            spellCheck={false}
            autoComplete="off"
            value={args[i] ?? ''}
            onChange={(e) => {
              const next = [...args]
              next[i] = e.target.value.toUpperCase()
              setArgs(next)
            }}
          />
        ))}
        <button type="submit" className="lib-button primary">
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M6.5 4.5v11l8.5-5.5z" />
          </svg>
          Run
        </button>
        {item.kind === 'chart' && (
          <button
            type="button"
            className="lib-button"
            onClick={() => {
              openInBuilder(item)
              runHere('BUILD', (s) => setStatus(s.kind === 'error' ? s : null))
            }}
          >
            Open in builder
          </button>
        )}
      </form>
      <StatusLine status={status} />
    </li>
  )
}

function NewMacro({
  library,
  onClose
}: {
  library: LibraryItem[]
  onClose(saved: string | null): void
}): React.JSX.Element {
  const [history, setHistory] = useState<string[] | null>(null)
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [status, setStatus] = useState<Status | null>(null)

  useEffect(() => {
    let live = true
    window.api
      .recentHistory(PICK_FROM)
      .then((entries) => live && setHistory(entries))
      .catch((e: Error) => live && setStatus(failed(e)))
    return () => {
      live = false
    }
  }, [])

  // Why each command that cannot go in a macro cannot, such as a Library name or a save.
  const unusable = useMemo(() => {
    const reasons = new Map<string, string>()
    for (const text of history ?? []) {
      const made = macroFromCommands('CHECK', [text], library)
      if (typeof made === 'string') reasons.set(text, made)
    }
    return reasons
  }, [history, library])

  // History is newest first; a macro runs its commands oldest first.
  const chosen = (history ?? []).filter((t) => picked.has(t) && !unusable.has(t)).reverse()
  const macro = chosen.length ? macroFromCommands(name || 'NEW', chosen, library) : null

  const toggle = (text: string): void => {
    const next = new Set(picked)
    if (!next.delete(text)) next.add(text)
    setPicked(next)
    setStatus(null)
  }

  const save = (e: FormEvent): void => {
    e.preventDefault()
    const problem = libraryNameProblem(name, library)
    const item = problem ?? macroFromCommands(name, chosen, library)
    if (typeof item === 'string') {
      setStatus({ kind: 'error', text: item })
      return
    }
    window.api.library
      .add({ ...item, description: description.trim() })
      .then((reason) => (reason ? setStatus({ kind: 'error', text: reason }) : onClose(name)))
      .catch((e: Error) => setStatus(failed(e)))
  }

  return (
    <form
      className="lib-new"
      onSubmit={save}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          onClose(null)
        }
      }}
    >
      <div className="lib-new-head">
        <h3>New macro from history</h3>
        <button type="button" className="lib-button quiet" onClick={() => onClose(null)}>
          Cancel
        </button>
      </div>
      <p className="lib-hint lib-new-intro">
        Pick the commands to replay, newest at the top. They run oldest first, and a symbol they all
        name becomes the macro’s parameter.
      </p>
      <ul className="lib-history" aria-label="Recent commands">
        {history?.length === 0 && <li className="lib-hint">No commands have been run yet.</li>}
        {history?.map((text) => {
          const reason = unusable.get(text)
          const order = chosen.indexOf(text) + 1
          return (
            <li key={text}>
              <label className={`lib-pick${reason ? ' unusable' : ''}`} title={reason}>
                <input
                  type="checkbox"
                  checked={order > 0}
                  disabled={reason !== undefined}
                  onChange={() => toggle(text)}
                />
                <span className="lib-pick-text num">{text}</span>
                {order > 0 && <span className="lib-order num">{order}</span>}
              </label>
            </li>
          )
        })}
      </ul>
      <div className="lib-new-foot">
        {macro && typeof macro !== 'string' && macro.kind === 'macro' && (
          <div className="lib-summary">
            <ol className="lib-steps num">
              {macro.steps.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>
            <p className="lib-params-line">
              {macro.params.length ? (
                <span>
                  <code className="num">$1</code> symbol, or the focused one when left out
                </span>
              ) : (
                'No parameters: the commands run as they were typed.'
              )}
            </p>
          </div>
        )}
        <div className="lib-edit-row">
          <label className="lib-field lib-field-name">
            <span className="lib-label">Name</span>
            <input
              className="lib-input code"
              value={name}
              maxLength={16}
              placeholder="MORNING"
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => {
                setName(e.target.value.toUpperCase())
                setStatus(null)
              }}
            />
          </label>
          <label className="lib-field lib-field-grow">
            <span className="lib-label">Description</span>
            <input
              className="lib-input"
              value={description}
              maxLength={MAX_DESCRIPTION}
              placeholder="What it is for"
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
        </div>
        <div className="lib-actions">
          <button
            type="submit"
            className="lib-button primary"
            disabled={!chosen.length || !name.trim()}
          >
            Save macro
          </button>
        </div>
        <StatusLine
          status={status ?? (typeof macro === 'string' ? { kind: 'error', text: macro } : null)}
          hint={chosen.length ? undefined : 'Pick one or more commands.'}
        />
      </div>
    </form>
  )
}

function LibraryEmpty({ onNew }: { onNew(): void }): React.JSX.Element {
  return (
    <EmptyState icon={LIBRARY_ICON} heading="Library is empty">
      <kbd>MACRO MORNING 3</kbd> saves your last three commands as a macro,{' '}
      <kbd>TEMPLATE OPEN5</kbd> saves the chart as a template, and <kbd>BUILD</kbd> opens the chart
      builder. Run anything saved here by typing its name.
      <button type="button" className="lib-button" onClick={onNew}>
        New macro from history
      </button>
    </EmptyState>
  )
}

export function LibraryPanel(): React.JSX.Element {
  const library = useLibrary()
  const focused = useWindow().focusedSymbol
  const [picking, setPicking] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)

  const openPicker = (): void => {
    setSaved(null)
    setPicking(true)
  }

  const closePicker = (name: string | null): void => {
    setPicking(false)
    if (name) setSaved(name)
  }

  return (
    <div className="library-panel">
      <PanelHeader
        sub={
          library.length ? `${library.length} item${library.length === 1 ? '' : 's'}` : undefined
        }
      />
      {picking ? (
        <NewMacro library={library} onClose={closePicker} />
      ) : library.length ? (
        <>
          <div className="lib-toolbar">
            <button type="button" className="lib-button" onClick={openPicker}>
              New macro from history
            </button>
            {saved && (
              <p className="lib-hint done" role="status">
                Saved. Type <kbd>{saved}</kbd> to run it.
              </p>
            )}
          </div>
          <div className="lib-scroll">
            {SECTIONS.map(({ kind, title }) => {
              const items = library.filter((i) => i.kind === kind)
              if (!items.length) return null
              return (
                <section key={kind} className="lib-section" aria-label={title}>
                  <h3 className="lib-label">{title}</h3>
                  <ul className="lib-list">
                    {items.map((item) => (
                      <ItemCard
                        key={item.id}
                        item={item}
                        focused={focused}
                        editing={editing === item.id}
                        onEdit={() => setEditing(item.id)}
                        onDone={() => setEditing(null)}
                      />
                    ))}
                  </ul>
                </section>
              )
            })}
          </div>
        </>
      ) : (
        <LibraryEmpty onNew={openPicker} />
      )}
    </div>
  )
}
