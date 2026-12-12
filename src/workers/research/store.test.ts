import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import type { ResearchMessage } from '../../shared/research'
import { migrate } from '../migrations'
import {
  addMessage,
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  listMessages,
  setSessionId,
  titleFrom
} from './store'

const database = (): DatabaseSync => {
  const db = new DatabaseSync(':memory:')
  migrate(db)
  return db
}

const message = (
  id: string,
  conversationId: string,
  createdAt: number,
  role: ResearchMessage['role'] = 'user'
): ResearchMessage => ({
  id,
  conversationId,
  role,
  blocks: [{ type: 'text', text: `${id} text` }],
  createdAt
})

describe('research store', () => {
  it('lists conversations by their latest message, newest first', () => {
    const db = database()
    createConversation(db, 'a', 'First', 100)
    createConversation(db, 'b', 'Second', 200)
    expect(listConversations(db).map((c) => c.id)).toEqual(['b', 'a'])
    addMessage(db, message('m1', 'a', 300))
    expect(listConversations(db).map((c) => c.id)).toEqual(['a', 'b'])
    expect(getConversation(db, 'a')).toMatchObject({ title: 'First', updatedAt: 300 })
  })

  it('keeps each message whole, in order', () => {
    const db = database()
    createConversation(db, 'a', 'Question', 100)
    const reply: ResearchMessage = {
      id: 'm2',
      conversationId: 'a',
      role: 'assistant',
      blocks: [
        { type: 'tool', name: 'Quotes', summary: 'SPY', ok: true },
        { type: 'text', text: 'SPY is **up**.' },
        {
          type: 'proposal',
          item: {
            kind: 'macro',
            name: 'MORNING',
            description: '',
            params: [{ name: 'symbol', kind: 'symbol' }],
            steps: ['$1 C 5D OVER']
          },
          why: 'Opens the day'
        },
        { type: 'sources', sources: [{ title: 'Example', url: 'https://example.com/' }] },
        { type: 'error', error: 'Stopped at a usage limit' }
      ],
      createdAt: 201
    }
    addMessage(db, message('m1', 'a', 200))
    addMessage(db, reply)
    expect(listMessages(db, 'a')).toEqual([message('m1', 'a', 200), reply])
  })

  it('remembers the session to resume', () => {
    const db = database()
    createConversation(db, 'a', 'Question', 100)
    setSessionId(db, 'a', '00000000-0000-4000-8000-000000000000')
    expect(getConversation(db, 'a')?.sessionId).toBe('00000000-0000-4000-8000-000000000000')
  })

  it('deletes a conversation with its messages, leaving the others', () => {
    const db = database()
    createConversation(db, 'a', 'One', 100)
    createConversation(db, 'b', 'Two', 100)
    addMessage(db, message('m1', 'a', 200))
    addMessage(db, message('m2', 'b', 200))
    deleteConversation(db, 'a')
    expect(getConversation(db, 'a')).toBeNull()
    expect(listMessages(db, 'a')).toEqual([])
    expect(listMessages(db, 'b')).toHaveLength(1)
  })
})

describe('titleFrom', () => {
  it('uses a short question as it is, on one line', () => {
    expect(titleFrom('  What moved\nSPY today?  ')).toBe('What moved SPY today?')
  })

  it('cuts a long one at a word', () => {
    const title = titleFrom(
      'Compare the implied volatility of NVDA and AMD options into earnings, and say which is richer'
    )
    expect(title).toBe('Compare the implied volatility of NVDA and AMD options into…')
    expect(title.length).toBeLessThanOrEqual(61)
  })
})
