import { describe, expect, it } from 'vitest'
import { COMMANDS, FOCUS, GRAMMAR, complete, parse } from './commands'

describe('parse', () => {
  it.each([
    ['AAPL', 'focus', 'AAPL', {}],
    ['aapl c 6m', 'chart', 'AAPL', { range: '6M' }],
    ['AAPL chart 6 months', 'chart', 'AAPL', { range: '6M' }],
    ['AAPL C LINE 1Y GO', 'chart', 'AAPL', { style: 'line', range: '1Y' }],
    ['C 5D', 'chart', null, { range: '5D' }],
    ['GP', 'chart', null, {}],
    ['C C 1Y', 'chart', 'C', { range: '1Y' }],
    ['$C', 'focus', 'C', {}],
    ['BRK.B C', 'chart', 'BRK.B', {}],
    ['THEME CB', 'theme', null, { theme: 'colorblind' }],
    ['TEXT +', 'text', null, { size: '+' }],
    ['text bigger', 'text', null, { size: 'bigger' }],
    ['VIEW SPLIT', 'view', null, { view: 'split' }],
    ['DETACH STUDY', 'detach', null, { module: 'study' }]
  ])('%s', (input, id, symbol, args) => {
    const result = parse(input)
    expect(result).toMatchObject({ ok: true, symbol, args })
    expect(result.ok && result.command.id).toBe(id)
  })

  it.each([
    ['', 'Type a command'],
    ['AAPL ZZ', 'Unknown command "ZZ"'],
    ['C 7X', 'does not understand "7X"'],
    ['THEME', 'needs a theme'],
    ['AAPL THEME DARK', 'THEME does not take a symbol'],
    ['$1ABC', 'not a valid symbol'],
    ['C 6M 1Y', 'does not understand "1Y"']
  ])('rejects %j', (input, message) => {
    const result = parse(input)
    expect(result.ok).toBe(false)
    expect(!result.ok && result.error).toContain(message)
  })
})

describe('complete', () => {
  const recent = ['AAPL', 'C', 'CRM', 'AMZN']
  const ranges = ['1D', '5D', '1M', '3M', '6M', 'YTD', '1Y', '2Y', '5Y']

  it.each([
    ['', []],
    ['A', ['AAPL', 'AMZN']],
    ['$A', ['$AAPL', '$AMZN']],
    ['C', ['$C', 'CRM']],
    ['th', ['THEME']],
    ['AAPL ', ['C']],
    ['AAPL C ', [...ranges, 'CANDLE', 'LINE']],
    ['aapl c 6m ', ['CANDLE', 'LINE']],
    ['AAPL chart 6 months l', ['LINE']],
    ['C C ', [...ranges, 'CANDLE', 'LINE']],
    ['THEME h', ['HIGH-CONTRAST']],
    ['THEME HIGHC', ['HIGH-CONTRAST']],
    ['THEME HC', []],
    ['AAPL THEME ', []],
    ['C 7X ', []]
  ])('%j', (input, tokens) => {
    expect(complete(input, recent).map((s) => s.token)).toEqual(tokens)
  })

  it('replaces the word being typed and leaves room for the next', () => {
    expect(complete('aapl c 6', recent)[0].text).toBe('aapl c 6M ')
    expect(complete('C', recent)[0].text).toBe('$C ')
  })
})

describe('help', () => {
  it.each([FOCUS, ...COMMANDS].map((c) => [c.example, c.id]))('example %s runs %s', (text, id) => {
    const result = parse(text)
    expect(result.ok && result.command.id).toBe(id)
  })

  it.each(GRAMMAR.map((g) => g.example))('grammar example %s parses', (text) => {
    expect(parse(text).ok).toBe(true)
  })
})
