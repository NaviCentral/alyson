import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import type { ResearchBlock, Source } from '../../shared/research'
import { APP_TOOLS, SERVER, toolSummary } from './tools'

// Builds a reply's blocks from the Agent SDK's messages: text as it streams, a chip for each
// tool, and at the end the sources. Every change is reported as the whole block at its index.

const TEXT_EVERY_MS = 60
const MAX_SOURCES = 12
const MAX_SEARCH_HITS = 6

const BUILT_IN_LABELS: Record<string, string> = { WebSearch: 'Web search', WebFetch: 'Read page' }
const PREFIX = `mcp__${SERVER}__`

function toolLabel(name: string): string {
  const own = name.startsWith(PREFIX) ? name.slice(PREFIX.length) : null
  return own && own in APP_TOOLS
    ? APP_TOOLS[own as keyof typeof APP_TOOLS]
    : (BUILT_IN_LABELS[name] ?? name)
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

const isWebUrl = (url: string): boolean => /^https?:\/\//i.test(url)

// Links Claude wrote into its text, in order.
export function citedLinks(text: string): Source[] {
  return [...text.matchAll(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g)].map((m) => ({
    title: m[1].trim(),
    url: m[2]
  }))
}

// What a reply failed with, said so the owner knows what to do. The CLI's own text already
// names a usage limit and when it resets.
export function describeFailure(code: string | undefined, text: string): string {
  const said = text.trim()
  if (code === 'authentication_failed' || /not logged in|please run \/login/i.test(said)) {
    return 'Claude is not signed in on this computer. Sign in with Claude Code (claude, then /login) and try again.'
  }
  if (code === 'rate_limit' || /hit your|reached your|out of (extra )?usage/i.test(said)) {
    return `Claude's usage limit is reached${said ? `: ${said}` : '.'}`
  }
  if (code === 'overloaded') return 'Claude is overloaded just now. Try again in a minute.'
  return said || 'Claude stopped with an error.'
}

export class Reply {
  readonly blocks: ResearchBlock[] = []
  sessionId: string | null = null
  // The tools Claude Code offered Claude, from the session's first message.
  offered: string[] = []
  // Why it failed, once it has.
  failure: string | null = null
  // Whether Claude wrote or did anything, so a failed resume can be retried without a trace.
  produced = false

  private readonly tools = new Map<string, { index: number; name: string; url?: string }>()
  private readonly streamed = new Set<string>()
  private readonly hits = new Map<string, string>()
  private readonly fetched: Source[] = []
  private textTimer: NodeJS.Timeout | undefined
  private textIndex = -1

  constructor(private readonly emit: (index: number, block: ResearchBlock) => void) {}

  handle(message: SDKMessage): void {
    switch (message.type) {
      case 'system':
        if (message.subtype === 'init') {
          this.sessionId = message.session_id
          this.offered = message.tools
        }
        return
      case 'stream_event':
        if (message.parent_tool_use_id === null) this.stream(message.event)
        return
      case 'assistant':
        if (message.parent_tool_use_id === null) this.assistant(message)
        return
      case 'user':
        if (message.parent_tool_use_id === null) this.toolResults(message)
        return
      case 'result':
        if (message.subtype === 'error_max_turns') {
          this.failure ??=
            'Claude used all the steps one answer may take. Ask it to carry on, or narrow the question.'
        } else if (message.subtype !== 'success') {
          this.failure ??= describeFailure(undefined, message.errors.join('; ') || message.subtype)
        } else if (message.is_error) {
          this.failure ??= describeFailure(undefined, message.result)
        }
        return
    }
  }

  // Shows a block that is not text, such as a proposal, after any text so far.
  add(block: ResearchBlock): void {
    this.flushText()
    this.blocks.push(block)
    this.produced = true
    this.emit(this.blocks.length - 1, block)
  }

  // The reply's blocks with its sources last; `ending` says why it ended early, if it did.
  finish(ending?: ResearchBlock): ResearchBlock[] {
    this.flushText()
    const sources = this.sources()
    if (sources.length) this.add({ type: 'sources', sources })
    if (ending) this.add(ending)
    return this.blocks
  }

  private stream(event: Extract<SDKMessage, { type: 'stream_event' }>['event']): void {
    if (event.type === 'message_start') {
      this.streamed.add(event.message.id)
    } else if (event.type === 'content_block_start' && event.content_block.type === 'text') {
      const last = this.blocks.at(-1)
      if (last?.type === 'text' && last.text.trim()) this.appendText('\n\n')
    } else if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
      this.appendText(event.delta.text)
    }
  }

  private assistant(message: Extract<SDKMessage, { type: 'assistant' }>): void {
    const content = message.message.content
    if (message.error) {
      const said = content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join(' ')
      this.failure ??= describeFailure(message.error, said)
      return
    }
    for (const block of content) {
      if (block.type === 'text' && !this.streamed.has(message.message.id)) {
        this.appendText(block.text)
      } else if (block.type === 'tool_use') {
        const input = isRecord(block.input) ? block.input : {}
        const own = block.name.startsWith(PREFIX) ? block.name.slice(PREFIX.length) : block.name
        this.add({
          type: 'tool',
          name: toolLabel(block.name),
          summary: toolSummary(own, input).slice(0, 120),
          ok: true
        })
        this.tools.set(block.id, {
          index: this.blocks.length - 1,
          name: block.name,
          url: typeof input.url === 'string' ? input.url : undefined
        })
      }
    }
  }

  private toolResults(message: Extract<SDKMessage, { type: 'user' }>): void {
    const { content } = message.message
    if (!Array.isArray(content)) return
    for (const part of content) {
      if (part.type !== 'tool_result') continue
      const tool = this.tools.get(part.tool_use_id)
      if (!tool) continue
      const block = this.blocks[tool.index]
      if (part.is_error && block.type === 'tool') {
        this.blocks[tool.index] = { ...block, ok: false }
        this.emit(tool.index, this.blocks[tool.index])
      }
      if (part.is_error) continue
      if (tool.name === 'WebSearch') this.searchHits(message.tool_use_result, part.content)
      if (tool.name === 'WebFetch') this.fetchedPage(message.tool_use_result, tool.url)
    }
  }

  // Search hits name the pages Claude may cite, and give their titles.
  private searchHits(result: unknown, content: unknown): void {
    const found: { title?: unknown; url?: unknown }[] = []
    if (isRecord(result) && Array.isArray(result.results)) {
      for (const r of result.results) {
        if (isRecord(r) && Array.isArray(r.content)) found.push(...r.content.filter(isRecord))
      }
    } else {
      // Without the structured result, the text Claude reads lists the links as JSON.
      const raw = typeof content === 'string' ? content : JSON.stringify(content ?? '')
      for (const m of raw.matchAll(/"title":"((?:[^"\\]|\\.)*)","url":"((?:[^"\\]|\\.)*)"/g)) {
        found.push({ title: m[1], url: m[2] })
      }
    }
    for (const hit of found) {
      if (typeof hit.url === 'string' && isWebUrl(hit.url) && !this.hits.has(hit.url)) {
        this.hits.set(hit.url, typeof hit.title === 'string' ? hit.title : hostOf(hit.url))
      }
    }
  }

  private fetchedPage(result: unknown, asked: string | undefined): void {
    const code = isRecord(result) && typeof result.code === 'number' ? result.code : 200
    const url = isRecord(result) && typeof result.url === 'string' ? result.url : asked
    if (!url || !isWebUrl(url) || code >= 400) return
    this.fetched.push({ title: this.hits.get(url) ?? hostOf(url), url })
  }

  // The pages the answer links to, then the pages Claude read; only the search hits when it did
  // neither, since the answer then rests on them.
  private sources(): Source[] {
    const text = this.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n')
    const all = new Map<string, Source>()
    for (const s of [...citedLinks(text), ...this.fetched]) {
      if (!all.has(s.url)) all.set(s.url, { title: this.hits.get(s.url) ?? s.title, url: s.url })
    }
    if (!all.size) {
      for (const [url, title] of [...this.hits].slice(0, MAX_SEARCH_HITS)) {
        all.set(url, { title, url })
      }
    }
    return [...all.values()].slice(0, MAX_SOURCES)
  }

  private appendText(text: string): void {
    if (!text) return
    this.produced = true
    const last = this.blocks.at(-1)
    if (last?.type === 'text') {
      last.text += text
    } else {
      this.blocks.push({ type: 'text', text })
    }
    this.textIndex = this.blocks.length - 1
    this.textTimer ??= setTimeout(() => this.flushText(), TEXT_EVERY_MS)
  }

  private flushText(): void {
    clearTimeout(this.textTimer)
    this.textTimer = undefined
    const block = this.blocks[this.textIndex]
    if (block?.type === 'text') this.emit(this.textIndex, { ...block })
    this.textIndex = -1
  }
}
