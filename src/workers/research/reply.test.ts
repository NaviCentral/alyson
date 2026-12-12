import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { describe, expect, it } from 'vitest'
import type { ResearchBlock } from '../../shared/research'
import { citedLinks, describeFailure, Reply } from './reply'

// Agent SDK messages in the shapes the CLI sends, cut down to the fields Reply reads.
const sdk = (message: object): SDKMessage => message as unknown as SDKMessage

const streamText = (id: string, text: string): SDKMessage[] => [
  sdk({
    type: 'stream_event',
    parent_tool_use_id: null,
    event: { type: 'message_start', message: { id } }
  }),
  sdk({
    type: 'stream_event',
    parent_tool_use_id: null,
    event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }
  }),
  sdk({
    type: 'stream_event',
    parent_tool_use_id: null,
    event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }
  }),
  sdk({
    type: 'assistant',
    parent_tool_use_id: null,
    message: { id, content: [{ type: 'text', text }] }
  })
]

const toolUse = (id: string, name: string, input: object): SDKMessage =>
  sdk({
    type: 'assistant',
    parent_tool_use_id: null,
    message: { id: `msg-${id}`, content: [{ type: 'tool_use', id, name, input }] }
  })

const toolResult = (id: string, result: unknown, isError = false): SDKMessage =>
  sdk({
    type: 'user',
    parent_tool_use_id: null,
    message: {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: id, is_error: isError, content: 'x' }]
    },
    tool_use_result: result
  })

function run(messages: SDKMessage[]): { reply: Reply; emitted: [number, ResearchBlock][] } {
  const emitted: [number, ResearchBlock][] = []
  const reply = new Reply((index, block) => emitted.push([index, block]))
  for (const m of messages) reply.handle(m)
  return { reply, emitted }
}

describe('Reply', () => {
  it('streams text once, with a chip for each tool between the parts', () => {
    const { reply } = run([
      ...streamText('m1', 'Checking.'),
      toolUse('t1', 'mcp__alyson__quotes', { symbols: ['SPY'] }),
      toolResult('t1', undefined),
      toolUse('t2', 'mcp__alyson__portfolio', {}),
      toolResult('t2', undefined, true),
      ...streamText('m2', 'SPY is up.')
    ])
    expect(reply.finish()).toEqual([
      { type: 'text', text: 'Checking.' },
      { type: 'tool', name: 'Quotes', summary: 'SPY', ok: true },
      { type: 'tool', name: 'Portfolio', summary: 'Balances and positions', ok: false },
      { type: 'text', text: 'SPY is up.' }
    ])
  })

  it('lists the pages the answer links to and the pages it read', () => {
    const { reply } = run([
      sdk({ type: 'system', subtype: 'init', session_id: 'session-1' }),
      toolUse('s1', 'WebSearch', { query: 'NVDA earnings date' }),
      toolResult('s1', {
        query: 'NVDA earnings date',
        results: [
          {
            tool_use_id: 'x',
            content: [
              { title: 'NVIDIA Investor Relations', url: 'https://investor.nvidia.com/' },
              { title: 'Unrelated', url: 'https://example.com/other' }
            ]
          }
        ]
      }),
      toolUse('f1', 'WebFetch', { url: 'https://www.sec.gov/filing', prompt: 'date?' }),
      toolResult('f1', { url: 'https://www.sec.gov/filing', code: 200, result: '...' }),
      ...streamText('m1', 'Earnings are on Feb 25 ([NVIDIA](https://investor.nvidia.com/)).')
    ])
    const blocks = reply.finish()
    expect(reply.sessionId).toBe('session-1')
    expect(blocks[0]).toEqual({
      type: 'tool',
      name: 'Web search',
      summary: 'NVDA earnings date',
      ok: true
    })
    expect(blocks.at(-1)).toEqual({
      type: 'sources',
      sources: [
        { title: 'NVIDIA Investor Relations', url: 'https://investor.nvidia.com/' },
        { title: 'sec.gov', url: 'https://www.sec.gov/filing' }
      ]
    })
  })

  it('falls back to the search hits when the answer cites nothing', () => {
    const { reply } = run([
      toolUse('s1', 'WebSearch', { query: 'q' }),
      toolResult('s1', {
        query: 'q',
        results: [
          'Some commentary',
          { tool_use_id: 'x', content: [{ title: 'A', url: 'https://a.example/' }] }
        ]
      }),
      ...streamText('m1', 'An answer.')
    ])
    expect(reply.finish().at(-1)).toEqual({
      type: 'sources',
      sources: [{ title: 'A', url: 'https://a.example/' }]
    })
  })

  it('takes a usage limit as the failure, not as Claude speaking', () => {
    const { reply } = run([
      sdk({
        type: 'assistant',
        parent_tool_use_id: null,
        error: 'rate_limit',
        message: {
          id: 'm1',
          content: [{ type: 'text', text: "You've hit your limit · resets 3pm" }]
        }
      }),
      sdk({ type: 'result', subtype: 'success', is_error: true, result: "You've hit your limit" })
    ])
    expect(reply.produced).toBe(false)
    expect(reply.failure).toBe(
      "Claude's usage limit is reached: You've hit your limit · resets 3pm"
    )
    expect(reply.finish({ type: 'error', error: reply.failure! })).toEqual([
      { type: 'error', error: reply.failure }
    ])
  })
})

describe('citedLinks', () => {
  it('finds markdown links to web pages only', () => {
    expect(citedLinks('See [a](https://a.example/x) and [b](javascript:alert(1)).')).toEqual([
      { title: 'a', url: 'https://a.example/x' }
    ])
  })
})

describe('describeFailure', () => {
  it('tells the owner to sign in when Claude Code is not logged in', () => {
    expect(describeFailure('authentication_failed', '')).toMatch(/not signed in/)
  })
})
