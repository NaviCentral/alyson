import { useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import type { Conversation } from '../../../shared/research'
import { PanelHeader } from '../layout/PanelHeader'
import { useAppState } from '../store'
import { Thread } from './research/Thread'
import { useResearch } from './research/useResearch'
import '../components/EmptyState.css'
import './research/research.css'

// The research conversation with Claude, on Opus at high effort. Claude reads market data, the
// portfolio and the web, and can propose Library items; it never places orders.

// Below this width, in em, the conversation list folds away and opens over the thread.
const WIDE_EM = 44

const SUGGESTIONS = [
  'What moved SPY today, and why?',
  'Summarise my positions and where the risk is.',
  'Make a macro for a symbol’s 5-day overlay and chain.'
]

function useWide(element: RefObject<HTMLElement | null>): boolean {
  const textSize = useAppState((s) => s.textSize)
  const [wide, setWide] = useState(true)
  useLayoutEffect(() => {
    const el = element.current!
    const measure = (): void =>
      setWide(el.clientWidth / parseFloat(getComputedStyle(el).fontSize) >= WIDE_EM)
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    measure()
    return () => observer.disconnect()
  }, [element, textSize])
  return wide
}

const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
const TIME = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' })

function when(ms: number): string {
  const date = new Date(ms)
  const today = new Date()
  if (date.toDateString() === today.toDateString()) return TIME.format(date)
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  return date.toDateString() === yesterday.toDateString() ? 'Yesterday' : DAY.format(date)
}

function ConversationRow({
  conversation,
  open,
  onOpen,
  onDelete
}: {
  conversation: Conversation
  open: boolean
  onOpen(): void
  onDelete(): void
}): React.JSX.Element {
  const [confirming, setConfirming] = useState(false)
  if (confirming) {
    return (
      <li className="rs-conversation confirming">
        <span>Delete this conversation?</span>
        <span className="rs-confirm">
          <button type="button" className="rs-button danger" onClick={onDelete}>
            Delete
          </button>
          <button
            type="button"
            className="rs-button"
            onClick={() => setConfirming(false)}
            autoFocus
          >
            Cancel
          </button>
        </span>
      </li>
    )
  }
  return (
    <li className={`rs-conversation${open ? ' open' : ''}`}>
      <button
        type="button"
        className="rs-conversation-open"
        onClick={onOpen}
        aria-current={open || undefined}
      >
        <span className="rs-conversation-title">{conversation.title}</span>
        <span className="rs-conversation-when">
          {conversation.replying && <span className="rs-live" title="Claude is answering" />}
          {when(conversation.updatedAt)}
        </span>
      </button>
      <button
        type="button"
        className="rs-conversation-delete"
        aria-label={`Delete ${conversation.title}`}
        title="Delete"
        onClick={() => setConfirming(true)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M7 7l10 10M17 7 7 17" />
        </svg>
      </button>
    </li>
  )
}

export function ResearchPanel(): React.JSX.Element {
  const research = useResearch()
  const { conversations, open, messages, replying, error } = research
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const wide = useWide(root)
  const [listShown, setListShown] = useState(true)
  const [drawer, setDrawer] = useState(false)
  const [draft, setDraft] = useState('')
  const showList = conversations.length > 0 && (wide ? listShown : drawer)

  // Buttons take focus from the composer; give it back so typing never lands in the command bar.
  const refocus = (): void => input.current?.focus()

  const openConversation = (id: string | null): void => {
    research.select(id)
    setDrawer(false)
    refocus()
  }

  // Cleared at once so typing can go on; given back if it could not be sent.
  const submit = (): void => {
    const text = draft.trim()
    if (!text || replying) return
    setDraft('')
    void research.send(text).then((sent) => sent || setDraft((now) => now || text))
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      submit()
    }
  }

  return (
    <div className={`research${wide ? ' wide' : ' narrow'}`} ref={root}>
      <PanelHeader>
        <span className="rs-head">
          <button
            type="button"
            className="rs-head-button"
            aria-pressed={showList}
            title={showList ? 'Hide conversations' : 'Show conversations'}
            disabled={!conversations.length}
            onClick={() => (wide ? setListShown(!listShown) : setDrawer(!drawer))}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 6h16M4 12h16M4 18h10" />
            </svg>
            <span className="rs-count">{conversations.length || ''}</span>
          </button>
          <button
            type="button"
            className="rs-head-button"
            title="New conversation"
            onClick={() => openConversation(null)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
            New
          </button>
        </span>
      </PanelHeader>

      {showList && (
        <nav className="rs-list" aria-label="Conversations">
          <ul>
            {conversations.map((c) => (
              <ConversationRow
                key={c.id}
                conversation={c}
                open={c.id === open}
                onOpen={() => openConversation(c.id)}
                onDelete={() => research.remove(c.id)}
              />
            ))}
          </ul>
        </nav>
      )}
      {!wide && drawer && <div className="rs-scrim" onClick={() => setDrawer(false)} />}

      <div className="rs-main">
        {open && messages.length ? (
          <Thread key={open} messages={messages} />
        ) : (
          <div className="rs-start">
            <svg className="empty-icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 4.5h16v11.5H9.5L4 20.5zM12 7.5l.9 1.9 1.9.9-1.9.9-.9 1.9-.9-1.9-1.9-.9 1.9-.9z" />
            </svg>
            <h3>Research with Claude</h3>
            <p>
              Claude reads live quotes, bars, option chains and your positions, and searches the
              web, citing what it finds. It can suggest macros and chart templates for the Library.
              It cannot place orders.
            </p>
            <ul className="rs-suggestions">
              {SUGGESTIONS.map((s) => (
                <li key={s}>
                  <button
                    type="button"
                    onClick={() => {
                      setDraft(s)
                      refocus()
                    }}
                  >
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <form
          className="rs-composer"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          {error && (
            <p className="rs-error" role="alert">
              {error}
            </p>
          )}
          <div className="rs-compose-box">
            <textarea
              ref={input}
              aria-label="Ask Claude"
              placeholder={
                open ? 'Ask a follow-up…' : 'Ask about the markets, a symbol or your positions…'
              }
              rows={Math.min(8, Math.max(1, draft.split('\n').length))}
              maxLength={8000}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
            />
            {replying ? (
              <button
                type="button"
                className="rs-send stop"
                aria-label="Stop"
                title="Stop"
                onClick={() => {
                  research.stop()
                  refocus()
                }}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="7" y="7" width="10" height="10" rx="1.5" />
                </svg>
              </button>
            ) : (
              <button
                type="submit"
                className="rs-send"
                aria-label="Send"
                title="Send"
                disabled={!draft.trim()}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 19V5M6 11l6-6 6 6" />
                </svg>
              </button>
            )}
          </div>
          <p className="rs-hint">
            <kbd>Enter</kbd> sends, <kbd>Shift</kbd>+<kbd>Enter</kbd> for a new line. Answers use
            your Claude plan.
          </p>
        </form>
      </div>
    </div>
  )
}
