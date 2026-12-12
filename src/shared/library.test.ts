import { describe, expect, it } from 'vitest'
import { DEFAULT_CHART } from './chart'
import { DEFAULT_LAYOUTS } from './defaults'
import { checkItemShape, expandMacro, isLayout, type Macro } from './library'

const macro = (fields: Partial<Macro>): Macro => ({
  kind: 'macro',
  id: 'm1',
  name: 'MORNING',
  description: '',
  params: [{ name: 'symbol', kind: 'symbol' }],
  steps: ['$1 C 5D OVER', '$1 OC'],
  createdAt: 0,
  updatedAt: 0,
  ...fields
})

describe('expandMacro', () => {
  it('fills the symbol from before or after the name, or else the focused one', () => {
    const steps = ['$SPY C 5D OVER', '$SPY OC']
    expect(expandMacro(macro({}), 'SPY', [], 'AAPL')).toEqual(steps)
    expect(expandMacro(macro({}), null, ['SPY'], 'AAPL')).toEqual(steps)
    expect(expandMacro(macro({}), null, [], 'SPY')).toEqual(steps)
    expect(expandMacro(macro({}), null, [], null)).toBe('MORNING needs a symbol')
  })

  it('fills value parameters in order and wants every one', () => {
    const levels = macro({
      params: [
        { name: 'symbol', kind: 'symbol' },
        { name: 'level', kind: 'value' }
      ],
      steps: ['$1 ALERT > $2']
    })
    expect(expandMacro(levels, 'SPY', ['600'], null)).toEqual(['$SPY ALERT > 600'])
    expect(expandMacro(levels, null, ['SPY', '600'], null)).toEqual(['$SPY ALERT > 600'])
    expect(expandMacro(levels, 'SPY', [], null)).toBe('MORNING needs a level')
    expect(expandMacro(levels, 'SPY', ['600', '700'], null)).toBe(
      'MORNING does not understand "700"'
    )
  })

  it('focuses a symbol given to a macro without a symbol parameter, then runs its steps', () => {
    const plain = macro({ params: [], steps: ['C 5D OVER', 'OC'] })
    expect(expandMacro(plain, 'TSLA', [], 'SPY')).toEqual(['$TSLA', 'C 5D OVER', 'OC'])
    expect(expandMacro(plain, null, [], 'SPY')).toEqual(['C 5D OVER', 'OC'])
  })
})

describe('checkItemShape', () => {
  it('upper-cases the name and keeps a macro’s steps and parameters', () => {
    expect(
      checkItemShape({
        kind: 'macro',
        name: ' morning ',
        params: [{ name: 'symbol', kind: 'symbol', extra: 1 }],
        steps: [' $1 C 5D OVER ']
      })
    ).toEqual({
      kind: 'macro',
      name: 'MORNING',
      description: '',
      params: [{ name: 'symbol', kind: 'symbol' }],
      steps: ['$1 C 5D OVER']
    })
  })

  it.each([
    ['a name that is too short', { kind: 'macro', name: 'M', params: [], steps: ['SPY'] }],
    ['a name with a space', { kind: 'macro', name: 'MY MACRO', params: [], steps: ['SPY'] }],
    ['no steps', { kind: 'macro', name: 'EMPTY', params: [], steps: [] }],
    ['a blank step', { kind: 'macro', name: 'BLANK', params: [], steps: ['  '] }],
    ['an unknown kind', { kind: 'script', name: 'RUNME', steps: ['SPY'] }],
    [
      'a chart that cannot be drawn',
      { kind: 'chart', name: 'BAD', chart: { ...DEFAULT_CHART, range: '7W' } }
    ],
    [
      'a derived line with no length',
      { kind: 'chart', name: 'BAD', chart: { ...DEFAULT_CHART, derived: [{ kind: 'sma' }] } }
    ],
    ['a layout of nothing', { kind: 'layout', name: 'BAD', module: 'trade', layout: {} }]
  ])('refuses %s', (_, input) => {
    expect(typeof checkItemShape(input)).toBe('string')
  })

  it('leaves the symbol open in a chart template and in every chart of a layout', () => {
    const chart = checkItemShape({
      kind: 'chart',
      name: 'OPEN5',
      chart: { ...DEFAULT_CHART, symbol: 'SPY', range: '5D', interval: 'minute' }
    })
    expect(chart).toMatchObject({ kind: 'chart', chart: { range: '5D' } })
    expect(chart).not.toHaveProperty('chart.symbol')

    const layout = DEFAULT_LAYOUTS['study:full']
    const withSymbol = JSON.parse(JSON.stringify(layout).replace('"symbol":null', '"symbol":"SPY"'))
    const saved = checkItemShape({
      kind: 'layout',
      name: 'DESK',
      module: 'study',
      layout: withSymbol
    })
    expect(JSON.stringify(saved)).not.toContain('SPY')
  })
})

describe('isLayout', () => {
  it('accepts every default layout and refuses broken ones', () => {
    for (const layout of Object.values(DEFAULT_LAYOUTS)) expect(isLayout(layout)).toBe(true)
    const panel = { id: 'p', type: 'chart', chart: DEFAULT_CHART }
    expect(isLayout({ kind: 'tabs', panels: [panel], active: 1 })).toBe(false)
    expect(isLayout({ kind: 'tabs', panels: [{ id: 'p', type: 'radio' }], active: 0 })).toBe(false)
    expect(
      isLayout({
        kind: 'split',
        direction: 'row',
        children: [{ kind: 'tabs', panels: [panel], active: 0 }],
        sizes: []
      })
    ).toBe(false)
  })
})
