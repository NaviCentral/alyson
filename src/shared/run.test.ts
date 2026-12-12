import { describe, expect, it } from 'vitest'
import { DEFAULT_CHART } from './chart'
import { DEFAULT_STATE } from './defaults'
import type { LibraryItem, NewLibraryItem } from './library'
import { describeInput, runInput, type RunEnv, type RunResult } from './run'

const item = (fields: NewLibraryItem): LibraryItem =>
  ({ id: fields.name, createdAt: 0, updatedAt: 0, ...fields }) as LibraryItem

const library: LibraryItem[] = [
  item({
    kind: 'macro',
    name: 'MORNING',
    description: '',
    params: [{ name: 'symbol', kind: 'symbol' }],
    steps: ['$1 C 5D OVER', '$1 ALERT > 600']
  }),
  item({ kind: 'macro', name: 'NESTED', description: '', params: [], steps: ['MORNING'] }),
  item({
    kind: 'chart',
    name: 'OPEN5',
    description: '',
    chart: { ...DEFAULT_CHART, range: '5D', interval: 'minute', grouping: 'session' }
  })
]

const env = (fields: Partial<RunEnv> = {}): RunEnv => ({
  window: 'main',
  state: DEFAULT_STATE,
  history: [],
  library,
  chartTarget: () => ({ key: 'trade:full', panelId: 'trade-chart' }),
  ...fields
})

const ok = (result: RunResult | { error: string }): RunResult => {
  if ('error' in result) throw new Error(result.error)
  return result
}

describe('runInput', () => {
  it('runs each command against the state the ones before it left', () => {
    const result = ok(runInput('TSLA; ALERT > 300', env()))
    expect(result.actions).toEqual([{ type: 'focusSymbol', window: 'main', symbol: 'TSLA' }])
    expect(result.alerts).toEqual([
      { symbol: 'TSLA', condition: 'above', level: 300, price: 'last', once: true }
    ])
  })

  it('changes nothing when any command in the input fails', () => {
    expect(runInput('TSLA; ALERT >', env())).toEqual({ error: '"ALERT >": ALERT needs a level' })
    expect(runInput('TSLA; ZZZZZZZZZZZZ', env())).toMatchObject({ error: expect.any(String) })
  })

  it('runs a macro’s steps for the symbol it is given, or the focused one', () => {
    const forTsla = ok(runInput('MORNING TSLA', env()))
    expect(forTsla.alerts).toEqual([expect.objectContaining({ symbol: 'TSLA', level: 600 })])
    expect(forTsla.actions[0]).toEqual({ type: 'focusSymbol', window: 'main', symbol: 'TSLA' })
    // The default window focuses SPY.
    expect(ok(runInput('MORNING', env())).alerts[0].symbol).toBe('SPY')
    expect(ok(runInput('NVDA; MORNING', env())).alerts[0].symbol).toBe('NVDA')
  })

  it('refuses a macro that runs another', () => {
    expect(runInput('NESTED', env())).toEqual({
      error: 'NESTED: NESTED cannot run MORNING; a macro runs commands only'
    })
  })

  it('shows a chart template on the chart, following the focused symbol', () => {
    const result = ok(runInput('AAPL OPEN5', env()))
    expect(result.actions).toContainEqual({ type: 'focusSymbol', window: 'main', symbol: 'AAPL' })
    expect(result.actions).toContainEqual({
      type: 'updateChart',
      key: 'trade:full',
      panelId: 'trade-chart',
      chart: expect.objectContaining({ symbol: null, range: '5D', grouping: 'session' })
    })
  })

  it('saves the last commands as a macro with the symbol they share as its parameter', () => {
    const history = ['SPY OC', 'spy c 6 months', 'THEME DARK']
    const result = ok(runInput('MACRO LOOK 2', env({ history })))
    expect(result.saves).toEqual([
      {
        kind: 'macro',
        name: 'LOOK',
        description: '',
        params: [{ name: 'symbol', kind: 'symbol' }],
        steps: ['$1 C 6M', '$1 OC']
      }
    ])
  })

  it('keeps a macro without parameters when its commands name no symbol or several', () => {
    const saved = (history: string[]): unknown =>
      ok(runInput(`MACRO LOOK ${history.length}`, env({ history }))).saves[0]
    expect(saved(['C 1Y', 'THEME DARK'])).toMatchObject({
      params: [],
      steps: ['THEME DARK', 'C 1Y']
    })
    expect(saved(['AAPL OC', 'SPY OC'])).toMatchObject({ params: [], steps: ['SPY OC', 'AAPL OC'] })
    // C is a code here, not Citigroup, so it stays as typed.
    expect(saved(['C 1Y', '$C OC'])).toMatchObject({ steps: ['$1 OC', 'C 1Y'] })
  })

  it('refuses to save over a name that is taken, a code, or more history than there is', () => {
    expect(runInput('MACRO MORNING 1', env({ history: ['SPY'] }))).toMatchObject({
      error: expect.stringContaining('already in the Library')
    })
    expect(runInput('MACRO LOOK 3', env({ history: ['SPY'] }))).toEqual({
      error: 'Only 1 command to save'
    })
    expect(runInput('MACRO LOOK 1', env({ history: ['MORNING'] }))).toMatchObject({
      error: expect.stringContaining('cannot run MORNING')
    })
  })

  it('saves the chart commands go to as a template with its symbol left open', () => {
    const result = ok(runInput('TEMPLATE SIXMONTH', env()))
    expect(result.saves).toEqual([
      {
        kind: 'chart',
        name: 'SIXMONTH',
        description: '',
        chart: expect.objectContaining({ range: '6M' })
      }
    ])
    expect(result.saves[0]).not.toHaveProperty('chart.symbol')
  })
})

describe('describeInput', () => {
  it('describes each command and names the focused symbol for ones that use it', () => {
    expect(describeInput('C 1Y; MORNING', library, 'SPY')).toEqual({
      text: 'Chart · SPY · 1 year ; Run MORNING · SPY · 2 steps'
    })
    expect(describeInput('OPEN5', library, 'AAPL')).toEqual({ text: 'Chart as OPEN5 · AAPL' })
  })
})
