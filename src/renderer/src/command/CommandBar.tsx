import { useCallback, useEffect, useMemo, useRef, useState, type SetStateAction } from 'react'
import {
  complete,
  parse,
  recentSymbols,
  type ParseResult,
  type Suggestion
} from '../../../shared/commands'
import { chartTarget } from '../layout/focus'
import { currentWindowId, dispatch, getState, useWindow } from '../store'
import { requestUi } from '../ui'
import { Completions } from './Completions'
import { isPrintable, keysTaken } from './keys'
import { useHistory } from './useHistory'
import './command.css'

type Parsed = Extract<ParseResult, { ok: true }>

interface Status {
  kind: 'done' | 'error'
  text: string
  // The input the status belongs to; typing anything else replaces it with the live hint.
  input: string
}

// A command without a symbol acts on the focused one, so the hint names it.
const hintFor = (result: Parsed, focused: string | null): string =>
  result.command.describe(
    result.symbol ?? (result.command.takesSymbol ? focused : null),
    result.args
  )

interface KeysProps {
  keys: string[]
  label: string
  onClick?: () => void
}

function Keys({ keys, label, onClick }: KeysProps): React.JSX.Element {
  const content = (
    <>
      {keys.map((k) => (
        <kbd key={k}>{k}</kbd>
      ))}
      <span>{label}</span>
    </>
  )
  return onClick ? (
    <button type="button" className="cmd-keys" onClick={onClick}>
      {content}
    </button>
  ) : (
    <span className="cmd-keys">{content}</span>
  )
}

export function CommandBar(): React.JSX.Element {
  const focusedSymbol = useWindow().focusedSymbol
  const history = useHistory()
  const barRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const [text, setText] = useState('')
  const [selected, setSelected] = useState(0)
  // Set once the user moves through the suggestions, so Enter takes the highlighted one.
  const [picked, setPicked] = useState(false)
  // Index into history while stepping through it with the arrows; -1 once the input is edited.
  const [recall, setRecall] = useState(-1)
  const [status, setStatus] = useState<Status | null>(null)

  const symbols = useMemo(() => recentSymbols(history.entries), [history.entries])
  const suggestions = useMemo(
    () => (recall >= 0 ? [] : complete(text, symbols)),
    [text, symbols, recall]
  )
  const parsed = useMemo(() => (text.trim() ? parse(text) : null), [text])
  const open = suggestions.length > 0
  const active = Math.min(selected, suggestions.length - 1)

  const edit = useCallback((update: SetStateAction<string>) => {
    setText(update)
    setSelected(0)
    setPicked(false)
    setRecall(-1)
  }, [])

  useEffect(() => inputRef.current?.focus(), [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || !isPrintable(e) || keysTaken()) return
      e.preventDefault()
      inputRef.current?.focus()
      edit((current) => current + e.key)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [edit])

  const accept = (s: Suggestion): void => edit(s.text)

  const fail = (error: string): void => {
    setStatus({ kind: 'error', text: error, input: text })
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      barRef.current?.animate(
        [
          { transform: 'translateX(0)' },
          { transform: 'translateX(-4px)' },
          { transform: 'translateX(3px)' },
          { transform: 'translateX(0)' }
        ],
        { duration: 180, easing: 'ease-out' }
      )
    }
  }

  const run = (): void => {
    const input = text.trim()
    if (!input) return
    const result = parse(input)
    if (!result.ok) {
      fail(result.error)
      return
    }

    const state = getState()
    const id = currentWindowId()
    const win = state.windows[id]
    if (!win) return
    const outcome = result.command.run(result.symbol, result.args, {
      window: id,
      state: win,
      chart: chartTarget(state, win)
    })
    for (const action of outcome.actions) dispatch(action)
    if (outcome.ui) requestUi(outcome.ui)
    if (outcome.alert) {
      window.api.alerts
        .add(outcome.alert)
        .then((error) => error && setStatus({ kind: 'error', text: error, input: '' }))
        .catch((error: Error) => setStatus({ kind: 'error', text: error.message, input: '' }))
    }

    history.remember(input)
    edit('')
    setStatus({ kind: 'done', text: hintFor(result, win.focusedSymbol), input: '' })
  }

  const stepHistory = (older: boolean): void => {
    const next = recall + (older ? 1 : -1)
    if (next >= history.entries.length) return
    setText(next < 0 ? '' : history.entries[next])
    setRecall(Math.max(next, -1))
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.nativeEvent.isComposing) return
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey
    const input = e.currentTarget
    switch (e.key) {
      case 'Enter':
        if (e.ctrlKey || e.metaKey || e.altKey) return
        e.preventDefault()
        if (open && picked) accept(suggestions[active])
        else run()
        return
      case 'Tab':
        if (!plain || !open) return
        e.preventDefault()
        accept(suggestions[active])
        return
      case 'ArrowRight':
        if (!plain || !open || input.selectionStart !== text.length) return
        e.preventDefault()
        accept(suggestions[active])
        return
      case 'ArrowUp':
      case 'ArrowDown': {
        if (!plain) return
        const up = e.key === 'ArrowUp'
        // The list grows upwards from the bar, so up moves away from the input.
        if (open) {
          e.preventDefault()
          const n = suggestions.length
          setSelected((active + (up ? 1 : -1) + n) % n)
          setPicked(true)
        } else if (!text.trim() || recall >= 0) {
          e.preventDefault()
          stepHistory(up)
        }
        return
      }
      case 'Escape':
        if (!plain) return
        e.preventDefault()
        if (text) edit('')
        else input.blur()
        return
    }
  }

  let hint: { kind: string; text: string } | null = null
  if (status && status.input === text) hint = status
  else if (parsed?.ok) hint = { kind: 'ok', text: hintFor(parsed, focusedSymbol) }
  else if (parsed && !open) hint = { kind: 'warn', text: parsed.error }

  const hide = (): void =>
    dispatch({ type: 'setCommandBar', window: currentWindowId(), visible: false })

  return (
    <div
      ref={barRef}
      className={`commandbar${status?.kind === 'error' && status.input === text ? ' failed' : ''}`}
      onMouseDown={(e) => {
        if (e.target === inputRef.current) return
        e.preventDefault()
        inputRef.current?.focus()
      }}
    >
      {open && <Completions items={suggestions} selected={active} onPick={accept} />}
      <span className="cmd-prompt" aria-hidden="true">
        ›
      </span>
      <input
        ref={inputRef}
        className="cmd-input"
        value={text}
        placeholder="Symbol or command, e.g. AAPL C 6M"
        aria-label="Command"
        role="combobox"
        aria-expanded={open}
        aria-controls={open ? 'cmd-suggestions' : undefined}
        aria-autocomplete="list"
        aria-activedescendant={open ? `cmd-suggestion-${active}` : undefined}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        onChange={(e) => edit(e.target.value)}
        onKeyDown={onKeyDown}
      />
      {hint && (
        <span
          key={hint.kind + hint.text}
          className={`cmd-hint ${hint.kind}`}
          role="status"
          onAnimationEnd={() => hint.kind === 'done' && setStatus(null)}
        >
          {hint.text}
        </span>
      )}
      <span className="cmd-spacer" />
      {open ? (
        <>
          <Keys keys={picked ? ['Tab', 'Enter'] : ['Tab']} label="accept" />
          <Keys keys={['↑', '↓']} label="choose" />
          {!picked && <Keys keys={['Enter']} label="run" />}
        </>
      ) : text.trim() ? (
        <>
          <Keys keys={['Enter']} label="run" />
          <Keys keys={['Esc']} label="clear" />
          {recall >= 0 && <Keys keys={['↑', '↓']} label="history" />}
        </>
      ) : (
        <>
          {history.entries.length > 0 && <Keys keys={['↑']} label="history" />}
          <Keys keys={['?']} label="help" onClick={() => requestUi('help')} />
          <Keys keys={['Ctrl', '`']} label="hide" onClick={hide} />
        </>
      )}
    </div>
  )
}
