import { describe, expect, it } from 'vitest'
import { COMMANDS, FOCUS, GRAMMAR, complete, parse, type CommandContext } from './commands'
import { MAIN_WINDOW } from './defaults'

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
    ['DETACH STUDY', 'detach', null, { module: 'study' }],
    ['SPY C 5D OVER', 'chart', 'SPY', { range: '5D', overlay: 'on' }],
    [
      'spy chart 5 days overlay median',
      'chart',
      'SPY',
      { range: '5D', overlay: 'on', across: 'median' }
    ],
    ['C OVER MEAN', 'chart', null, { overlay: 'on', across: 'mean' }],
    ['C NOOVER', 'chart', null, { overlay: 'off' }]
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
    ['C 6M 1Y', 'does not understand "1Y"'],
    ['C OVER NOOVER', 'does not understand "NOOVER"'],
    ['C MED MEAN', 'does not understand "MEAN"']
  ])('rejects %j', (input, message) => {
    const result = parse(input)
    expect(result.ok).toBe(false)
    expect(!result.ok && result.error).toContain(message)
  })
})

describe('chart', () => {
  const ctx: CommandContext = {
    window: 'main',
    state: MAIN_WINDOW,
    chart: { key: 'trade:full', panelId: 'trade-chart' }
  }
  const chartOf = (input: string): unknown => {
    const result = parse(input)
    if (!result.ok) throw new Error(result.error)
    const actions = result.command.run(result.symbol, result.args, ctx).actions
    return actions.find((a) => a.type === 'updateChart')?.chart
  }

  it.each([
    // The plan's example: the last five days overlaid with a median line, in one command.
    ['SPY C 5D OVER', { range: '5D', interval: 'minute', grouping: 'session', across: ['median'] }],
    ['C OVER', { range: '5D', interval: 'minute', grouping: 'session', across: ['median'] }],
    ['C 5D OVER MEAN', { range: '5D', interval: 'minute', grouping: 'session', across: ['mean'] }],
    ['C MED', { range: '5D', interval: 'minute', grouping: 'session', across: ['median'] }],
    ['C 1D', { range: '1D', interval: 'minute', grouping: 'none' }],
    ['C 6M', { range: '6M', interval: 'day', grouping: 'none' }],
    ['C NOOVER', { grouping: 'none' }],
    ['C LINE', { style: 'line' }]
  ])('%s', (input, chart) => {
    expect(chartOf(input)).toEqual(chart)
  })

  it('says what the overlay command will do', () => {
    const result = parse('SPY C 5D OVER')
    expect(result.ok && result.command.describe(result.symbol, result.args)).toBe(
      'Chart · SPY · 5 days · sessions overlaid · median'
    )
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
    ['AAPL C ', [...ranges, 'CANDLE', 'LINE', 'OVER']],
    ['aapl c 6m ', ['CANDLE', 'LINE', 'OVER', 'NOOVER', 'MED', 'MEAN']],
    ['aapl c 5d o', ['OVER']],
    ['AAPL chart 6 months l', ['LINE']],
    ['C C ', [...ranges, 'CANDLE', 'LINE', 'OVER']],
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
