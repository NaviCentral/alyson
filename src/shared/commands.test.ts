import { describe, expect, it } from 'vitest'
import { DEFAULT_CHART } from './chart'
import {
  COMMANDS,
  FOCUS,
  GRAMMAR,
  commandReference,
  complete,
  libraryNameProblem,
  macroStepsProblem,
  parse,
  parseCall,
  type CommandContext,
  type Outcome
} from './commands'
import { DEFAULT_STATE, MAIN_WINDOW } from './defaults'
import type { LibraryItem } from './library'

// What a command sees besides its window and chart.
const rest = { app: DEFAULT_STATE, history: [], library: [] }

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
    ['AAPL OC', 'chain', 'AAPL', {}],
    ['aapl chain', 'chain', 'AAPL', {}],
    ['SPX OMON GO', 'chain', 'SPX', {}],
    ['OC', 'chain', null, {}],
    ['OC C', 'chart', 'OC', {}],
    ['$OC OC', 'chain', 'OC', {}],
    ['SPY ALERT > 600', 'alert', 'SPY', { condition: 'above', level: 600 }],
    ['SPY ALERT < 580', 'alert', 'SPY', { condition: 'below', level: 580 }],
    [
      'spy alert below 580.25 mid repeat',
      'alert',
      'SPY',
      { condition: 'below', level: 580.25, price: 'mid', repeat: 'repeat' }
    ],
    [
      'QQQ ALRT 500 OVER ONCE GO',
      'alert',
      'QQQ',
      { condition: 'above', level: 500, repeat: 'once' }
    ],
    ['C ALERT >= 70.5', 'alert', 'C', { condition: 'above', level: 70.5 }],
    ['ALERT < .5', 'alert', null, { condition: 'below', level: 0.5 }],
    ['ALERTS', 'alerts', null, {}],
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
    ['AAPL OC 6M', 'OC does not understand "6M"'],
    ['SPY ALERT 600', 'ALERT needs a condition'],
    ['SPY ALERT >', 'ALERT needs a level'],
    ['SPY ALERT > 0', 'does not understand "0"'],
    ['SPY ALERT > -5', 'does not understand "-5"'],
    ['SPY ALERT > 6O0', 'does not understand "6O0"'],
    ['SPY ALERT > 600 610', 'does not understand "610"'],
    ['SPY ALERT > < 600', 'does not understand "<"'],
    ['SPY ALERTS', 'ALERTS does not take a symbol'],
    ['C OVER NOOVER', 'does not understand "NOOVER"'],
    ['C MED MEAN', 'does not understand "MEAN"']
  ])('rejects %j', (input, message) => {
    const result = parse(input)
    expect(result.ok).toBe(false)
    expect(!result.ok && result.error).toContain(message)
  })
})

describe('alert commands', () => {
  const ctx = (focusedSymbol: string | null): CommandContext => ({
    window: 'main',
    state: { ...MAIN_WINDOW, focusedSymbol },
    chart: null,
    ...rest
  })
  const outcome = (input: string, focused: string | null = 'AAPL'): Outcome => {
    const result = parse(input)
    if (!result.ok) throw new Error(result.error)
    return result.command.run(result.symbol, result.args, ctx(focused))
  }

  it('creates a one-time alert on the last trade unless told otherwise', () => {
    expect(outcome('SPY ALERT > 600')).toEqual({
      actions: [],
      alert: { symbol: 'SPY', condition: 'above', level: 600, price: 'last', once: true }
    })
    expect(outcome('SPY ALERT UNDER 579.5 MID EVERY').alert).toEqual({
      symbol: 'SPY',
      condition: 'below',
      level: 579.5,
      price: 'mid',
      once: false
    })
  })

  it('uses the focused symbol when none is typed, and needs one', () => {
    expect(outcome('ALERT < 180', 'AAPL').alert).toMatchObject({ symbol: 'AAPL', level: 180 })
    expect(outcome('ALERT < 180', null)).toEqual({ actions: [] })
  })
})

describe('chart', () => {
  const ctx: CommandContext = {
    window: 'main',
    state: MAIN_WINDOW,
    chart: { key: 'trade:full', panelId: 'trade-chart' },
    ...rest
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
    ['A', ['AAPL', 'AMZN', 'ALERT', 'ALERTS']],
    ['$A', ['$AAPL', '$AMZN']],
    ['C', ['$C', 'CRM', 'CHAIN']],
    ['o', ['OC']],
    ['th', ['THEME']],
    ['AAPL ', ['C', 'OC', 'ALERT']],
    ['AAPL OC ', []],
    ['SPY ALERT ', ['ABOVE', 'BELOW', 'LAST', 'MID', 'ONCE', 'REPEAT']],
    ['SPY ALERT >', []],
    ['SPY ALERT > 600 ', ['LAST', 'MID', 'ONCE', 'REPEAT']],
    ['SPY ALERT b', ['BELOW']],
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

describe('run', () => {
  const ctx: CommandContext = { window: 'main', state: MAIN_WINDOW, chart: null, ...rest }

  it('focuses the symbol and shows its option chain', () => {
    const result = parse('AAPL OC')
    expect(result.ok && result.command.run(result.symbol, result.args, ctx).actions).toEqual([
      { type: 'focusSymbol', window: 'main', symbol: 'AAPL' },
      { type: 'showPanel', window: 'main', panel: 'chain' }
    ])
  })

  it("shows the focused symbol's chain when none is given", () => {
    const result = parse('OMON')
    expect(result.ok && result.command.run(result.symbol, result.args, ctx).actions).toEqual([
      { type: 'showPanel', window: 'main', panel: 'chain' }
    ])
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

describe('Library names', () => {
  const item = (name: string, kind: 'macro' | 'chart' = 'macro'): LibraryItem =>
    kind === 'macro'
      ? {
          kind,
          name,
          id: name,
          description: '',
          params: [],
          steps: ['SPY'],
          createdAt: 0,
          updatedAt: 0
        }
      : { kind, name, id: name, description: '', chart: DEFAULT_CHART, createdAt: 0, updatedAt: 0 }
  // OPEN is also a ticker, and C a code.
  const library = [item('MORNING'), item('OPEN'), item('OPEN5', 'chart')]
  const call = (input: string): unknown => {
    const result = parseCall(input, library)
    if (!result.ok) return result.error
    return result.kind === 'item'
      ? ['item', result.item.name, result.symbol, result.args]
      : ['command', result.command.id, result.symbol]
  }

  it('reads a name before or after a symbol, codes first and a $ for a symbol', () => {
    expect(call('MORNING')).toEqual(['item', 'MORNING', null, []])
    expect(call('morning spy')).toEqual(['item', 'MORNING', null, ['SPY']])
    expect(call('SPY MORNING')).toEqual(['item', 'MORNING', 'SPY', []])
    expect(call('OPEN')).toEqual(['item', 'OPEN', null, []])
    expect(call('$OPEN')).toEqual(['command', 'focus', 'OPEN'])
    expect(call('$OPEN OC')).toEqual(['command', 'chain', 'OPEN'])
    expect(call('OPEN5 AAPL')).toEqual(['item', 'OPEN5', 'AAPL', []])
    expect(call('OPEN5 AAPL TSLA')).toBe('OPEN5 does not understand "TSLA"')
  })

  it('gives way to built-in codes when naming', () => {
    expect(libraryNameProblem('THEME', library)).toBe('THEME is a built-in command')
    expect(libraryNameProblem('MORNING', library)).toContain('already in the Library')
    expect(libraryNameProblem('MORNING', library, 'MORNING')).toBeNull()
    expect(libraryNameProblem('9LIVES', library)).toContain('starting with a letter')
  })

  it('checks macro steps with their symbol parameters filled in', () => {
    const symbol = [{ name: 'symbol', kind: 'symbol' as const }]
    expect(macroStepsProblem(['$1 C 5D', '$1 OC'], symbol, library)).toBeNull()
    expect(macroStepsProblem(['$2 OC'], symbol, library)).toContain('a parameter the macro')
    expect(macroStepsProblem(['$1 FLY'], symbol, library)).toContain('Unknown command "FLY"')
    expect(macroStepsProblem(['MORNING'], [], library)).toContain('cannot run MORNING')
    expect(macroStepsProblem(['MACRO AGAIN'], [], library)).toContain('cannot save')
  })

  it('writes a reference naming every code and Library item, for Claude', () => {
    const reference = commandReference(library)
    for (const code of COMMANDS.flatMap((c) => c.codes)) expect(reference).toContain(code)
    for (const { name } of library) expect(reference).toContain(`- ${name}:`)
  })

  it('suggests Library names with the commands', () => {
    expect(complete('MOR', [], library).map((s) => [s.token, s.tag])).toEqual([
      ['MORNING', 'macro']
    ])
    expect(complete('SPY OPE', [], library).map((s) => s.token)).toEqual(['OPEN', 'OPEN5'])
    expect(complete('MORNING ', [], library)).toEqual([])
  })
})
