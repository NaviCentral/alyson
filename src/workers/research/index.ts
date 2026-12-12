import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Options } from '@anthropic-ai/claude-agent-sdk'
import type {
  Conversation,
  ResearchBlock,
  ResearchMessage,
  ResearchSendRequest,
  ResearchUpdate
} from '../../shared/research'
import type { ServiceAsks } from '../../shared/services'
import type { DailyBarsService } from '../bars'
import { agentBase } from '../claude'
import { listLibrary } from '../libraryStore'
import { ask } from '../serve'
import { askedAt, replayed, systemPrompt } from './prompt'
import { describeFailure, Reply } from './reply'
import {
  addMessage,
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  listMessages,
  setSessionId,
  titleFrom,
  type StoredConversation
} from './store'
import { APP_TOOLS, appServer, appToolName, SERVER, type Ask } from './tools'

// The research conversation on Opus at high effort (docs/PLAN.md, Claude). A question is saved
// and answered at once; the reply streams out through `update` and is saved when it ends.

type Sdk = typeof import('@anthropic-ai/claude-agent-sdk')

const MODEL = 'claude-opus-5-5'
// Bounds one reply's tool calls, since every turn draws on the subscription's limits.
const MAX_TURNS = 30
// Replies running at once across conversations (docs/PLAN.md, Concurrency).
const MAX_RUNNING = 2

// The only Claude Code tools research gets. Everything else (files, shell, subagents) is left
// out by `tools`, refused by `disallowedTools` should it come back, refused by the permission
// mode as not allowed, and stops the reply if the session still offers it.
const BUILT_INS = ['WebSearch', 'WebFetch']
const BLOCKED = [
  'Agent',
  'AskUserQuestion',
  'Bash',
  'BashOutput',
  'CronCreate',
  'CronDelete',
  'Edit',
  'EnterPlanMode',
  'EnterWorktree',
  'ExitPlanMode',
  'ExitWorktree',
  'Glob',
  'Grep',
  'KillShell',
  'LSP',
  'ListMcpResourcesTool',
  'Monitor',
  'MultiEdit',
  'NotebookEdit',
  'PowerShell',
  'Read',
  'ReadMcpResourceTool',
  'SendMessage',
  'Skill',
  'Task',
  'TaskOutput',
  'TaskStop',
  'TodoWrite',
  'ToolSearch',
  'Workflow',
  'Write'
]
const ALLOWED = new Set([
  ...BUILT_INS,
  ...Object.keys(APP_TOOLS).map((n) => appToolName(n as keyof typeof APP_TOOLS))
])

const askMain: Ask = (method, ...params) => ask<ServiceAsks, typeof method>(method, ...params)

interface Running {
  replyId: string
  createdAt: number
  reply: Reply
  abort: AbortController
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

export class ResearchService {
  private readonly running = new Map<string, Running>()

  constructor(
    private readonly db: () => DatabaseSync,
    private readonly dataDir: string,
    private readonly update: (update: ResearchUpdate) => void,
    private readonly dailyBars: DailyBarsService,
    private readonly ask: Ask = askMain,
    private readonly now: () => number = Date.now
  ) {}

  conversations(): Conversation[] {
    return listConversations(this.db()).map(({ id, title, createdAt, updatedAt }) => ({
      id,
      title,
      createdAt,
      updatedAt,
      replying: this.running.has(id)
    }))
  }

  messages(conversationId: string): ResearchMessage[] {
    const saved = listMessages(this.db(), conversationId)
    const running = this.running.get(conversationId)
    if (!running) return saved
    return [
      ...saved,
      {
        id: running.replyId,
        conversationId,
        role: 'assistant',
        blocks: running.reply.blocks.map((b) => ({ ...b })),
        createdAt: running.createdAt,
        pending: true
      }
    ]
  }

  send(request: ResearchSendRequest): { conversationId: string; messageId: string } {
    const text = request.text.trim()
    if (!text) throw new Error('Nothing to send')
    if (request.conversationId && this.running.has(request.conversationId)) {
      throw new Error('Claude is still answering in this conversation')
    }
    if (this.running.size >= MAX_RUNNING) {
      throw new Error('Claude is answering in other conversations. Wait for one to finish.')
    }
    const db = this.db()
    const now = this.now()
    const conversation = request.conversationId
      ? getConversation(db, request.conversationId)
      : createConversation(db, randomUUID(), titleFrom(text), now)
    if (!conversation) throw new Error('That conversation has been deleted')
    const conversationId = conversation.id
    const history = listMessages(db, conversationId)
    addMessage(db, {
      id: randomUUID(),
      conversationId,
      role: 'user',
      blocks: [{ type: 'text', text }],
      createdAt: now
    })

    const replyId = randomUUID()
    const running: Running = {
      replyId,
      createdAt: now + 1,
      abort: new AbortController(),
      reply: new Reply((index, block) =>
        this.update({ type: 'block', conversationId, messageId: replyId, index, block })
      )
    }
    this.running.set(conversationId, running)
    this.publishList()
    void this.answer(conversation, running, text, history)
    return { conversationId, messageId: replyId }
  }

  cancel(conversationId: string): void {
    this.running.get(conversationId)?.abort.abort()
  }

  remove(conversationId: string): Conversation[] {
    this.cancel(conversationId)
    const conversation = getConversation(this.db(), conversationId)
    deleteConversation(this.db(), conversationId)
    if (conversation?.sessionId) this.forgetSession(conversation.sessionId)
    this.publishList()
    return this.conversations()
  }

  private publishList(): void {
    this.update({ type: 'conversations', conversations: this.conversations() })
  }

  // The Agent SDK keeps each session's transcript under the user's Claude config folder, by
  // working directory (the data directory). It holds what the tools read, balances included, so
  // it goes when its conversation does.
  private forgetSession(sessionId: string): void {
    void import('@anthropic-ai/claude-agent-sdk')
      .then((sdk) => sdk.deleteSession(sessionId, { dir: this.dataDir }))
      .catch(() => {})
  }

  private async answer(
    conversation: StoredConversation,
    running: Running,
    text: string,
    history: ResearchMessage[]
  ): Promise<void> {
    const { reply, abort } = running
    let ending: ResearchBlock | undefined
    try {
      const sdk = await import('@anthropic-ai/claude-agent-sdk')
      const resume =
        conversation.sessionId &&
        (await sdk
          .getSessionInfo(conversation.sessionId, { dir: this.dataDir })
          .catch(() => undefined))
          ? conversation.sessionId
          : null
      const question = `${askedAt(this.now())}\n${text}`
      await this.query(sdk, running, resume ? question : replayed(history) + question, resume)
      // A session that cannot be resumed fails before Claude says anything; the stored text
      // then carries the conversation instead.
      if (resume && reply.failure && !reply.produced && !abort.signal.aborted) {
        reply.failure = null
        await this.query(sdk, running, replayed(history) + question, null)
        // Only one session per conversation is kept on disk: the new one if it answered,
        // otherwise the old one, to try again next time.
        const fresh = reply.sessionId
        if (reply.failure) {
          if (fresh && fresh !== resume) this.forgetSession(fresh)
          reply.sessionId = resume
        } else if (fresh !== resume) {
          this.forgetSession(resume)
        }
      }
      if (reply.failure) ending = { type: 'error', error: reply.failure }
    } catch (error) {
      if (!abort.signal.aborted) {
        ending = { type: 'error', error: describeFailure(undefined, messageOf(error)) }
      }
    }
    if (abort.signal.aborted) ending = { type: 'stopped' }
    this.finish(conversation.id, running, ending)
  }

  private async query(
    sdk: Sdk,
    running: Running,
    prompt: string,
    resume: string | null
  ): Promise<void> {
    const options: Options = {
      ...agentBase(this.dataDir),
      model: MODEL,
      effort: 'high',
      // Rendered fresh for each request, so a resumed conversation sees the Library as it is now.
      systemPrompt: {
        type: 'custom',
        prompt: systemPrompt(listLibrary(this.db()), this.now()),
        snapshot: false
      },
      tools: BUILT_INS,
      allowedTools: [...ALLOWED],
      disallowedTools: BLOCKED,
      // The allowed tools run without asking and anything else is refused, so nothing waits on
      // a permission prompt that no one would see.
      permissionMode: 'dontAsk',
      mcpServers: {
        [SERVER]: appServer(sdk, {
          db: this.db,
          dailyBars: this.dailyBars,
          ask: this.ask,
          now: this.now,
          propose: (item, why) => running.reply.add({ type: 'proposal', item, why })
        })
      },
      strictMcpConfig: true,
      includePartialMessages: true,
      // Needed to resume the session with the next question; see forgetSession for where it is.
      persistSession: true,
      abortController: running.abort,
      maxTurns: MAX_TURNS,
      ...(resume && { resume })
    }
    for await (const message of sdk.query({ prompt, options })) {
      running.reply.handle(message)
      // The options above should leave only these tools; if Claude Code ever offers more, no
      // answer is worth running with them.
      const extra = running.reply.offered.filter((name) => !ALLOWED.has(name))
      if (extra.length) {
        running.reply.failure = `Research stopped: Claude Code offered tools it must not have (${extra.join(', ')}).`
        return
      }
    }
  }

  private finish(conversationId: string, running: Running, ending?: ResearchBlock): void {
    const blocks = running.reply.finish(ending)
    if (!blocks.length) running.reply.add({ type: 'error', error: 'Claude gave no answer.' })
    const message: ResearchMessage = {
      id: running.replyId,
      conversationId,
      role: 'assistant',
      blocks: running.reply.blocks,
      createdAt: running.createdAt
    }
    const db = this.db()
    const { sessionId } = running.reply
    try {
      if (getConversation(db, conversationId)) {
        if (sessionId) setSessionId(db, conversationId, sessionId)
        addMessage(db, message)
      } else if (sessionId) {
        this.forgetSession(sessionId)
      }
    } catch (error) {
      console.error('Saving a research reply failed:', messageOf(error))
    }
    this.running.delete(conversationId)
    this.update({ type: 'done', conversationId, message })
    this.publishList()
  }
}
