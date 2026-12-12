import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { Options, SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { Quote } from '../../shared/broker'
import type { ResearchMessage, ResearchUpdate } from '../../shared/research'
import type { ResearchAccount } from '../../shared/services'
import { DailyBarsService } from '../bars'
import { openDatabase } from '../db'
import { Massive } from '../massive'
import { ResearchService } from './index'
import { getConversation } from './store'
import type { Ask } from './tools'

// Two short questions to Opus through the subscription login, with the main process's answers
// stubbed: the app tools are offered and called without a permission prompt, text streams,
// a web search leaves sources, the second question resumes the first's session, and Claude Code
// offers no file or shell tool. Run by hand: npx vitest run --config vitest.smoke.config.mts

// agentBase finds the bundled Claude Code binary with require, as the app's bundle can.
;(globalThis as { require?: NodeJS.Require }).require ??= createRequire(import.meta.url)

const seen = vi.hoisted(() => ({ messages: [] as SDKMessage[], options: [] as Options[] }))

vi.mock('@anthropic-ai/claude-agent-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof import('@anthropic-ai/claude-agent-sdk')>()
  return {
    ...sdk,
    query: (params: Parameters<typeof sdk.query>[0]) => {
      seen.options.push(params.options!)
      return (async function* () {
        for await (const message of sdk.query(params)) {
          seen.messages.push(message)
          yield message
        }
      })()
    }
  }
})

const NOW = Date.now()

const SPY: Quote = {
  symbol: 'SPY',
  bid: 612.3,
  ask: 612.38,
  bidSize: 4,
  askSize: 6,
  last: 612.34,
  lastSize: 100,
  lastTime: NOW - 60_000,
  dayVolume: 41_000_000,
  dayOpen: 608.1,
  dayHigh: 613.0,
  dayLow: 607.5,
  prevClose: 609.2,
  time: NOW
}

const ACCOUNTS: ResearchAccount[] = [{ account: 'Smoke …0001', balance: null, positions: [] }]

const asked: string[] = []
const ask = (async (method: string) => {
  asked.push(method)
  if (method === 'quotes') return [SPY]
  if (method === 'portfolio') return ACCOUNTS
  throw new Error('Not answered in the smoke test')
}) as Ask

const dataDir = mkdtempSync(join(tmpdir(), 'alyson-research-smoke-'))
let database: DatabaseSync | undefined
const db = (): DatabaseSync => (database ??= openDatabase(join(dataDir, 'alyson.db')))

const updates: ResearchUpdate[] = []
const service = new ResearchService(
  db,
  dataDir,
  (update) => updates.push(update),
  new DailyBarsService(db, new Massive(), () => {}),
  ask
)

async function reply(messageId: string): Promise<ResearchMessage> {
  for (;;) {
    const done = updates.find((u) => u.type === 'done' && u.message.id === messageId)
    if (done?.type === 'done') return done.message
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}

const textOf = (m: ResearchMessage): string =>
  m.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n')

const ALLOWED = /^(WebSearch|WebFetch|mcp__alyson__\w+)$/

describe('research conversation, against Claude', () => {
  let conversationId = ''

  afterAll(async () => {
    if (conversationId) service.remove(conversationId)
    await new Promise((resolve) => setTimeout(resolve, 1000))
    database?.close()
    rmSync(dataDir, { recursive: true, force: true })
  })

  it('answers with the app tools and the web, streaming, and offers nothing else', async () => {
    const sent = service.send({
      conversationId: null,
      text: 'Get the quote for SPY with the quotes tool, and do one web search for a recent S&P 500 headline. Answer in at most three short sentences, with the headline linked.'
    })
    conversationId = sent.conversationId
    const message = await reply(sent.messageId)
    const init = seen.messages.find((m) => m.type === 'system' && m.subtype === 'init')

    console.log('Tools offered:', init?.type === 'system' && 'tools' in init ? init.tools : init)
    console.log('Reply:', JSON.stringify(message.blocks, null, 2))
    console.log('Asked the main process:', asked)

    expect(init && 'tools' in init && init.tools.every((t) => ALLOWED.test(t))).toBe(true)
    expect(message.blocks.some((b) => b.type === 'error')).toBe(false)
    expect(message.blocks).toContainEqual({
      type: 'tool',
      name: 'Quotes',
      summary: 'SPY',
      ok: true
    })
    expect(message.blocks.some((b) => b.type === 'tool' && b.name === 'Web search')).toBe(true)
    expect(message.blocks.some((b) => b.type === 'sources')).toBe(true)
    expect(textOf(message)).toContain('612.34')
  })

  it('continues the conversation by resuming its session', async () => {
    const session = getConversation(db(), conversationId)?.sessionId
    expect(session).toBeTruthy()
    const sent = service.send({
      conversationId,
      text: 'Which ticker did I ask about? Reply with the ticker only.'
    })
    const message = await reply(sent.messageId)
    console.log('Second reply:', JSON.stringify(message.blocks))

    expect(seen.options).toHaveLength(2)
    expect(seen.options[1].resume).toBe(session)
    expect(textOf(message)).toMatch(/SPY/)
  })

  it('streams a longer answer to the panel as it is written', async () => {
    const sent = service.send({
      conversationId: null,
      text: 'Without using any tools, explain in about 150 words what an iron condor is and when a trader might use one.'
    })
    const message = await reply(sent.messageId)
    service.remove(sent.conversationId)
    const textUpdates = updates.filter(
      (u) => u.type === 'block' && u.messageId === sent.messageId && u.block.type === 'text'
    )
    const lengths = textUpdates.map((u) =>
      u.type === 'block' && u.block.type === 'text' ? u.block.text.length : 0
    )
    console.log('Text updates, by length so far:', lengths)

    expect(message.blocks.some((b) => b.type === 'error')).toBe(false)
    expect(textUpdates.length).toBeGreaterThan(2)
  })
})
