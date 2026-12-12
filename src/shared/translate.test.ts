import { describe, expect, it } from 'vitest'
import type { LibraryItem } from './library'
import { checkAnswer, translateSystemPrompt, translateUserPrompt } from './translate'

const library: LibraryItem[] = [
  {
    id: 'm',
    kind: 'macro',
    name: 'MORNING',
    description: 'Open the day',
    params: [{ name: 'symbol', kind: 'symbol' }],
    steps: ['$1 C 5D OVER', '$1 OC'],
    createdAt: 0,
    updatedAt: 0
  }
]

describe('the translation prompt', () => {
  it('carries the grammar and the Library', () => {
    const system = translateSystemPrompt(library)
    expect(system).toContain('ALERT')
    expect(system).toContain('MORNING: Open the day')
    expect(system).toContain('$1 C 5D OVER; $1 OC')
  })

  it('carries the window’s context with the text', () => {
    const prompt = translateUserPrompt(
      { text: 'chart it for a year', focusedSymbol: 'NVDA', module: 'study' },
      '2026-12-11'
    )
    expect(prompt).toContain('Focused symbol: NVDA')
    expect(prompt).toContain('Module in front: Study')
    expect(prompt).toContain('2026-12-11')
    expect(prompt).toContain('Text: chart it for a year')
    expect(
      translateUserPrompt({ text: 'x y', focusedSymbol: null, module: 'trade' }, '2026-12-11')
    ).toContain('Focused symbol: none')
  })
})

describe('checkAnswer', () => {
  it('joins commands that parse, Library names included', () => {
    expect(
      checkAnswer({ commands: ['TSLA OC', 'tsla alert < 300', 'MORNING AAPL'] }, library)
    ).toEqual({ ok: true, commands: 'TSLA OC; tsla alert < 300; MORNING AAPL', skipped: [] })
  })

  it('splits an entry holding several commands', () => {
    expect(checkAnswer({ commands: ['SPY C 5D OVER; SPY OC'] }, library)).toMatchObject({
      ok: true,
      commands: 'SPY C 5D OVER; SPY OC'
    })
  })

  it('leaves out commands that do not parse, and says which', () => {
    expect(checkAnswer({ commands: ['TSLA OC', 'TSLA BUY 100'] }, library)).toEqual({
      ok: true,
      commands: 'TSLA OC',
      skipped: ['TSLA BUY 100']
    })
  })

  it('fails when no command parses', () => {
    const result = checkAnswer({ commands: ['TSLA BUY 100', 'C 7M'] }, library)
    expect(result).toEqual({
      ok: false,
      error: expect.stringContaining('"TSLA BUY 100", which does not parse')
    })
  })

  it('passes on why Claude cannot, even beside commands', () => {
    expect(checkAnswer({ cannot: 'The app cannot place orders.' }, library)).toEqual({
      ok: false,
      error: 'The app cannot place orders.'
    })
    expect(checkAnswer({ commands: ['TSLA OC'], cannot: 'No orders.' }, library)).toEqual({
      ok: false,
      error: 'No orders.'
    })
  })

  it('fails on an answer with nothing usable in it', () => {
    for (const answer of [undefined, null, 'TSLA OC', {}, { commands: [] }, { commands: [3] }]) {
      expect(checkAnswer(answer, library).ok).toBe(false)
    }
  })
})
