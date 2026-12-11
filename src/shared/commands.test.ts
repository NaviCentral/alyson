import { describe, expect, it } from 'vitest'
import { parse } from './commands'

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
