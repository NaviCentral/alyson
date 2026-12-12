import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { DerivedLine } from '../../../../shared/chart'
import { KIND_NAMES, type NewLibraryItem } from '../../../../shared/library'
import type { ResearchBlock, ResearchMessage, Source } from '../../../../shared/research'
import { runTyped } from '../../command/runTyped'
import { useLibrary } from '../../useLibrary'
import { Markdown } from './Markdown'
import { errorText } from './useResearch'

type ToolBlock = Extract<ResearchBlock, { type: 'tool' }>

const WEB_TOOLS = new Set(['Web search', 'Read page'])

const ICONS = {
  web: (
    <path d="M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM3.5 12h17M12 3.5c2.4 2.3 3.6 5.1 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.1-3.6-8.5s1.2-6.2 3.6-8.5z" />
  ),
  data: <path d="M4 19.5h16M6.5 16v-5M11 16V6.5M15.5 16v-7M20 16V9.5" />,
  proposal: (
    <path d="M12 4l1.8 4.2L18 10l-4.2 1.8L12 16l-1.8-4.2L6 10l4.2-1.8zM18 15.5l.8 1.7 1.7.8-1.7.8-.8 1.7-.8-1.7-1.7-.8 1.7-.8z" />
  )
}

function Icon({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <svg className="rs-icon" viewBox="0 0 24 24" aria-hidden="true">
      {children}
    </svg>
  )
}

function ToolChips({
  tools,
  working
}: {
  tools: ToolBlock[]
  working: boolean
}): React.JSX.Element {
  return (
    <ul className="rs-tools" aria-label="What Claude looked at">
      {tools.map((t, i) => (
        <li
          key={i}
          className={`rs-tool${t.ok ? '' : ' failed'}${working && i === tools.length - 1 ? ' working' : ''}`}
          title={t.ok ? `${t.name}: ${t.summary}` : `${t.name} failed: ${t.summary}`}
        >
          <Icon>
            {WEB_TOOLS.has(t.name)
              ? ICONS.web
              : t.name === 'Proposal'
                ? ICONS.proposal
                : ICONS.data}
          </Icon>
          <span className="rs-tool-name">{t.name}</span>
          {t.summary && <span className="rs-tool-summary">{t.summary}</span>}
        </li>
      ))}
    </ul>
  )
}

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

function Sources({ sources }: { sources: Source[] }): React.JSX.Element {
  return (
    <div className="rs-sources">
      <h4>Sources</h4>
      <ol>
        {sources.map((s) => (
          <li key={s.url}>
            {s.url.startsWith('https://') ? (
              <a href={s.url} target="_blank" rel="noreferrer" title={s.url}>
                <span className="rs-source-title">{s.title}</span>
                <span className="rs-source-host">{hostOf(s.url)}</span>
              </a>
            ) : (
              <span title={s.url}>
                <span className="rs-source-title">{s.title}</span>
                <span className="rs-source-host">{hostOf(s.url)}</span>
              </span>
            )}
          </li>
        ))}
      </ol>
    </div>
  )
}

const LINE_NAMES: Record<DerivedLine['kind'], string> = {
  sma: 'SMA',
  ema: 'EMA',
  vwap: 'VWAP',
  median: 'median',
  mean: 'mean',
  band: 'band'
}

function describeLine(line: DerivedLine): string {
  if (line.kind === 'band') return `band ${line.length} × ${line.width}`
  return 'length' in line ? `${LINE_NAMES[line.kind]} ${line.length}` : LINE_NAMES[line.kind]
}

function ItemDetail({ item }: { item: NewLibraryItem }): React.JSX.Element | null {
  if (item.kind === 'macro') {
    return (
      <>
        {item.params.length > 0 && (
          <p className="rs-proposal-params">
            {item.params.map((p, i) => (
              <span key={i}>
                <code>${i + 1}</code> {p.name === p.kind ? p.name : `${p.name} (${p.kind})`}
              </span>
            ))}
          </p>
        )}
        <ol className="rs-proposal-steps">
          {item.steps.map((step, i) => (
            <li key={i}>
              <code>{step}</code>
            </li>
          ))}
        </ol>
      </>
    )
  }
  if (item.kind === 'chart') {
    const { chart } = item
    const parts = [
      chart.range,
      chart.interval === 'minute' ? 'minute bars' : 'daily bars',
      chart.style === 'line' ? 'line' : 'candles',
      ...(chart.grouping === 'session' ? ['sessions overlaid'] : []),
      ...chart.derived.map(describeLine),
      ...(chart.grouping === 'session'
        ? (chart.across ?? []).map((a) => `${a} across sessions`)
        : [])
    ]
    return <p className="rs-proposal-chart">{parts.join(' · ')}</p>
  }
  return null
}

function ProposalCard({ item, why }: { item: NewLibraryItem; why: string }): React.JSX.Element {
  const library = useLibrary()
  const saved = library.some((i) => i.name === item.name && i.kind === item.kind)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const save = (): void => {
    setBusy(true)
    window.api.library
      .add(item)
      .then(setProblem)
      .catch((e) => setProblem(errorText(e)))
      .finally(() => setBusy(false))
  }

  const run = (): void => {
    setProblem(null)
    const result = runTyped(item.name, [], setProblem)
    if ('error' in result) setProblem(result.error)
  }

  return (
    <section
      className="rs-proposal"
      aria-label={`Proposed ${KIND_NAMES[item.kind].toLowerCase()} ${item.name}`}
    >
      <header>
        <Icon>{ICONS.proposal}</Icon>
        <span className="rs-proposal-kind">{KIND_NAMES[item.kind]}</span>
        <code className="rs-proposal-name">{item.name}</code>
        {saved && <span className="rs-proposal-saved">In the Library</span>}
      </header>
      {why && <p className="rs-proposal-why">{why}</p>}
      {item.description && item.description !== why && (
        <p className="rs-proposal-description">{item.description}</p>
      )}
      <ItemDetail item={item} />
      <div className="rs-proposal-actions">
        {saved ? (
          <button type="button" className="rs-button primary" onClick={run}>
            Run {item.name}
          </button>
        ) : (
          <button type="button" className="rs-button primary" onClick={save} disabled={busy}>
            Save to Library
          </button>
        )}
        <span
          className={problem ? 'rs-proposal-note error' : 'rs-proposal-note'}
          role={problem ? 'alert' : undefined}
        >
          {problem ??
            (saved ? 'Runs from the command bar by name too.' : 'Not saved until you save it.')}
        </span>
      </div>
    </section>
  )
}

function Notice({
  block
}: {
  block: Extract<ResearchBlock, { type: 'error' | 'stopped' }>
}): React.JSX.Element {
  return block.type === 'stopped' ? (
    <p className="rs-notice">Stopped.</p>
  ) : (
    <p className="rs-notice error" role="alert">
      {block.error}
    </p>
  )
}

function Reply({ message }: { message: ResearchMessage }): React.JSX.Element {
  // Updates can arrive out of order for a moment, leaving a hole until the next one fills it.
  const blocks = message.blocks.filter(Boolean)
  const parts: ReactNode[] = []
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i]
    if (block.type === 'tool') {
      const tools: ToolBlock[] = []
      while (i < blocks.length && blocks[i].type === 'tool') tools.push(blocks[i++] as ToolBlock)
      i--
      parts.push(
        <ToolChips key={i} tools={tools} working={!!message.pending && i === blocks.length - 1} />
      )
    } else if (block.type === 'text') {
      parts.push(<Markdown key={i} text={block.text} />)
    } else if (block.type === 'proposal') {
      parts.push(<ProposalCard key={i} item={block.item} why={block.why} />)
    } else if (block.type === 'sources') {
      parts.push(<Sources key={i} sources={block.sources} />)
    } else {
      parts.push(<Notice key={i} block={block} />)
    }
  }
  return (
    <div className="rs-reply">
      {parts}
      {message.pending && (
        <p className="rs-working" aria-live="polite">
          <span className="rs-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          {blocks.length ? 'Working' : 'Thinking'}
        </p>
      )}
    </div>
  )
}

function Question({ message }: { message: ResearchMessage }): React.JSX.Element {
  const text = message.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n')
  return (
    <div className="rs-question">
      <p>{text}</p>
    </div>
  )
}

export function Thread({ messages }: { messages: ResearchMessage[] }): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)

  // Follows the reply as it grows, unless the reader has scrolled up to read something.
  useLayoutEffect(() => {
    const el = box.current
    if (el && pinned.current) el.scrollTop = el.scrollHeight
  }, [messages])

  return (
    <div
      className="rs-thread"
      ref={box}
      onScroll={(e) => {
        const el = e.currentTarget
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
      }}
    >
      {messages.map((m) =>
        m.role === 'user' ? <Question key={m.id} message={m} /> : <Reply key={m.id} message={m} />
      )}
    </div>
  )
}
