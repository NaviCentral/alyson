import { describe, expect, it } from 'vitest'
import { DEFAULT_CHART } from './chart'
import { macroFromCommands } from './commands'
import { canOverlay, changeChart, readLine, removeParam, type ChartSettings } from './editing'
import { openChart, type LibraryItem } from './library'

const library: LibraryItem[] = [
  {
    kind: 'macro',
    id: 'm',
    name: 'MORNING',
    description: '',
    params: [],
    steps: ['SPY'],
    createdAt: 0,
    updatedAt: 0
  }
]

describe('macroFromCommands', () => {
  it('makes the one symbol the commands share its parameter', () => {
    expect(macroFromCommands('LOOK', ['aapl c 6 months', 'AAPL OC; THEME DARK'], library)).toEqual({
      kind: 'macro',
      name: 'LOOK',
      description: '',
      params: [{ name: 'symbol', kind: 'symbol' }],
      steps: ['$1 C 6M', '$1 OC', 'THEME DARK']
    })
  })

  it('keeps the commands as typed when they name no symbol or several', () => {
    expect(macroFromCommands('LOOK', ['C 1Y', 'THEME DARK'], library)).toMatchObject({
      params: [],
      steps: ['C 1Y', 'THEME DARK']
    })
    expect(macroFromCommands('LOOK', ['SPY OC', 'QQQ OC'], library)).toMatchObject({
      params: [],
      steps: ['SPY OC', 'QQQ OC']
    })
  })

  it('refuses Library items, saves, commands that no longer parse, and nothing', () => {
    expect(macroFromCommands('LOOK', ['SPY', 'MORNING'], library)).toContain('cannot run MORNING')
    expect(macroFromCommands('LOOK', ['SPY', 'MACRO LOOK 1'], library)).toContain('cannot save')
    expect(macroFromCommands('LOOK', ['TEMPLATE OPEN5'], library)).toContain('cannot save')
    expect(macroFromCommands('LOOK', ['SPY FLY'], library)).toContain('no longer runs')
    expect(macroFromCommands('LOOK', [], library)).toBe('No commands to save yet')
  })
})

describe('chart builder', () => {
  const settings: ChartSettings = openChart(DEFAULT_CHART)!

  it('changes a chart the way a command would', () => {
    expect(changeChart(settings, { range: '5D' })).toMatchObject({
      range: '5D',
      interval: 'minute'
    })
    const overlaid = changeChart(changeChart(settings, { range: '5D' }), { overlay: true })
    expect(overlaid).toMatchObject({ grouping: 'session', range: '5D' })
    // A range that cannot be overlaid ends the overlay.
    expect(changeChart(overlaid, { range: '1D' })).toMatchObject({ grouping: 'none' })
    expect(changeChart(overlaid, { range: '1Y' })).toMatchObject({
      grouping: 'none',
      interval: 'day'
    })
  })

  it('overlays only ranges of several intraday sessions', () => {
    expect(canOverlay('5D')).toBe(true)
    expect(canOverlay('1D')).toBe(false)
    expect(canOverlay('1M')).toBe(false)
  })

  it('accepts only lines a template may hold', () => {
    expect(readLine({ kind: 'ema', length: ' 21 ', width: '' })).toEqual({
      kind: 'ema',
      length: 21
    })
    expect(readLine({ kind: 'band', length: '20', width: '2.5' })).toEqual({
      kind: 'band',
      length: 20,
      width: 2.5
    })
    expect(readLine({ kind: 'vwap', length: '', width: '' })).toEqual({ kind: 'vwap' })
    expect(readLine({ kind: 'sma', length: '', width: '' })).toContain('A length')
    expect(readLine({ kind: 'sma', length: '1', width: '' })).toContain('A length')
    expect(readLine({ kind: 'sma', length: '20.5', width: '' })).toContain('A length')
    expect(readLine({ kind: 'band', length: '20', width: '0' })).toContain('A band')
    expect(readLine({ kind: 'band', length: '20', width: '6' })).toContain('A band')
  })
})

describe('removeParam', () => {
  it('renumbers the parameters after the one removed', () => {
    expect(removeParam(['$1 C 5D', '$3 OC', 'ALERT > $3'], 1)).toEqual([
      '$1 C 5D',
      '$2 OC',
      'ALERT > $2'
    ])
  })

  it('refuses to remove a parameter a step still uses', () => {
    expect(removeParam(['$1 C 5D', '$2 ALERT > $3'], 1)).toBe('Take $2 out of the steps first')
  })
})
