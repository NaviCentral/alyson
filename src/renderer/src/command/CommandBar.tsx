import { useCallback, useEffect, useMemo, useRef, useState, type SetStateAction } from 'react'
import { complete, recentSymbols, type Suggestion } from '../../../shared/commands'
import { describeInput } from '../../../shared/run'
import { looksLikeFreeText } from '../../../shared/translate'
import { currentWindowId, dispatch, useWindow } from '../store'
import { requestUi } from '../ui'
import { useLibrary } from '../useLibrary'
import { Completions } from './Completions'
import { isPrintable, keysTaken } from './keys'
import { runTyped } from './runTyped'
import { useHistory } from './useHistory'
import './command.css'

interface Status {
  kind: 'done' | 'error'
  text: string
  // The input the status belongs to; typing anything else replaces it with the live hint.
  input: string
}

// Commands Claude wrote for the user's own words, waiting in the bar for Enter.
interface Answer {
  words: string
  commands: string
  skipped: string[]
}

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
  const library = useLibrary()
  const barRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const [text, setText] = useState('')
  const [selected, setSelected] = useState(0)
  // Set once the user moves through the suggestions, so Enter takes the highlighted one.
  const [picked, setPicked] = useState(false)
  // Index into history while stepping through it with the arrows; -1 once the input is edited.
  const [recall, setRecall] = useState(-1)
  const [status, setStatus] = useState<Status | null>(null)
  // Waiting for Claude to answer the words in the bar.
  const [asking, setAsking] = useState(false)
  const [answer, setAnswer] = useState<Answer | null>(null)
  // Counts asks, so an answer that arrives after the user moved on is ignored.
  const askId = useRef(0)

  const symbols = useMemo(() => recentSymbols(history.entries), [history.entries])
  const suggestions = useMemo(
    () => (recall >= 0 ? [] : complete(text, symbols, library)),
    [text, symbols, recall, library]
  )
  const described = useMemo(
    () => (text.trim() ? describeInput(text, library, focusedSymbol) : null),
    [text, library, focusedSymbol]
  )
  const open = suggestions.length > 0
  const active = Math.min(selected, suggestions.length - 1)
  const freeText = !!described && 'error' in described && looksLikeFreeText(text)
  const fromClaude = answer !== null && text === answer.commands

  const abandon = useCallback(() => {
    askId.current++
    setAsking(false)
  }, [])

  const edit = useCallback(
    (update: SetStateAction<string>) => {
      abandon()
      setText(update)
      setSelected(0)
      setPicked(false)
      setRecall(-1)
    },
    [abandon]
  )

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

  const fail = (error: string, input = text): void => {
    setStatus({ kind: 'error', text: error, input })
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

  // Nothing runs from here: Claude's commands go into the bar for the user to check.
  const ask = (words: string): void => {
    const id = ++askId.current
    const typed = text
    setAsking(true)
    setStatus(null)
    const late = (): boolean => askId.current !== id
    window.api.claude.translate(words).then(
      (result) => {
        if (late()) return
        setAsking(false)
        if (!result.ok) {
          fail(result.error, typed)
          return
        }
        edit(result.commands)
        setAnswer({ words: typed, commands: result.commands, skipped: result.skipped })
      },
      (error: Error) => {
        if (late()) return
        setAsking(false)
        fail(error.message, typed)
      }
    )
  }

  const run = (): void => {
    const input = text.trim()
    if (!input || asking) return
    // Only words the parser cannot read go to Claude; a command that parses but cannot run,
    // such as MACRO with a taken name, fails here as it always has.
    if (freeText) {
      ask(input)
      return
    }
    const result = runTyped(input, history.entries, (error) =>
      setStatus({ kind: 'error', text: error, input: '' })
    )
    if ('error' in result) {
      fail(result.error)
      return
    }

    history.remember(input)
    edit('')
    setStatus({ kind: 'done', text: result.done.join(' ; '), input: '' })
  }

  const stepHistory = (older: boolean): void => {
    const next = recall + (older ? 1 : -1)
    if (next >= history.entries.length) return
    abandon()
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
        if (asking) abandon()
        else if (fromClaude && answer) edit(answer.words)
        else if (text) edit('')
        else input.blur()
        return
    }
  }

  let hint: { kind: string; text: string; title?: string } | null = null
  if (asking) hint = { kind: 'asking', text: 'Asking Claude…' }
  else if (status && status.input === text) hint = status
  else if (fromClaude && answer && described && 'text' in described) {
    const left = answer.skipped.map((s) => `"${s}"`).join(', ')
    hint = {
      kind: 'claude',
      text: described.text + (left ? ` · left out ${left}, which does not parse` : '')
    }
  } else if (described && 'text' in described) hint = { kind: 'ok', text: described.text }
  else if (described && !open) {
    // For plain words the parser's complaint is noise; it stays on hover.
    hint = freeText
      ? { kind: 'ask', text: 'Enter asks Claude for the commands', title: described.error }
      : { kind: 'warn', text: described.error }
  }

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
        placeholder="Symbol, command or plain words, e.g. AAPL C 6M"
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
          title={hint.title}
          role="status"
          onAnimationEnd={() => hint.kind === 'done' && setStatus(null)}
        >
          {hint.text}
        </span>
      )}
      <span className="cmd-spacer" />
      {asking ? (
        <Keys keys={['Esc']} label="stop waiting" />
      ) : open ? (
        <>
          <Keys keys={picked ? ['Tab', 'Enter'] : ['Tab']} label="accept" />
          <Keys keys={['↑', '↓']} label="choose" />
          {!picked && <Keys keys={['Enter']} label="run" />}
        </>
      ) : text.trim() ? (
        <>
          <Keys keys={['Enter']} label={freeText ? 'ask Claude' : 'run'} />
          <Keys keys={['Esc']} label={fromClaude ? 'your words' : 'clear'} />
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
