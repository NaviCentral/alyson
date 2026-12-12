import { describe, expect, it } from 'vitest'
import type { ResearchMessage } from '../../shared/research'
import { askedAt, replayed, systemPrompt } from './prompt'

const message = (role: ResearchMessage['role'], text: string): ResearchMessage => ({
  id: text,
  conversationId: 'c',
  role,
  blocks: [
    { type: 'tool', name: 'Quotes', summary: 'SPY', ok: true },
    { type: 'text', text }
  ],
  createdAt: 0
})

describe('replayed', () => {
  it('gives the conversation so far as text, without tool chips', () => {
    const text = replayed([message('user', 'How is SPY?'), message('assistant', 'Up 0.4%.')])
    expect(text).toContain('Owner: How is SPY?\n\nYou: Up 0.4%.')
    expect(text).not.toContain('Quotes')
  })

  it('keeps the newest turns when the whole thread is too long', () => {
    const old = message('user', 'x'.repeat(30_000))
    const text = replayed([old, message('user', 'Latest question'), message('assistant', 'Answer')])
    expect(text).not.toContain('xxx')
    expect(text).toContain('Owner: Latest question')
  })

  it('is empty for a new conversation', () => {
    expect(replayed([])).toBe('')
  })
})

describe('prompts', () => {
  const now = Date.parse('2026-12-11T15:00:00Z')

  it('dates each question in Eastern time with the session trading', () => {
    expect(askedAt(now)).toBe('[Asked Fri, Dec 11, 10:00 ET, regular hours trading.]')
  })

  it('tells Claude there are no order tools and gives it the commands', () => {
    const prompt = systemPrompt([], now)
    expect(prompt).toContain('Today is 2026-12-11')
    expect(prompt).toContain('there are no order tools')
    expect(prompt).toContain('SPY C 5D OVER; SPY OC')
  })
})
