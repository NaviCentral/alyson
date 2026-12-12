import { describe, expect, it } from 'vitest'
import { DEFAULT_CHART, chartChange, intradayRange, type ChartSpec } from './chart'

describe('chartChange', () => {
  const fiveDay: ChartSpec = { ...DEFAULT_CHART, range: '5D', interval: 'minute' }

  it.each([
    [
      'an intraday range streams minute bars',
      { range: '1D' },
      undefined,
      { range: '1D', interval: 'minute', grouping: 'none' }
    ],
    [
      'a daily range draws from daily bars',
      { range: '6M' },
      undefined,
      { range: '6M', interval: 'day', grouping: 'none' }
    ],
    [
      'five days can stay overlaid',
      { range: '5D' },
      undefined,
      { range: '5D', interval: 'minute' }
    ],
    [
      'an overlay with no range takes five days',
      { overlay: true },
      undefined,
      { grouping: 'session', range: '5D', interval: 'minute' }
    ],
    [
      'an overlay keeps a range it can use',
      { overlay: true },
      fiveDay,
      { grouping: 'session', range: '5D', interval: 'minute' }
    ],
    [
      'an overlay replaces a range it cannot use',
      { range: '6M', overlay: true },
      undefined,
      { grouping: 'session', range: '5D', interval: 'minute' }
    ],
    [
      'one session cannot be overlaid',
      { overlay: true },
      { ...fiveDay, range: '1D' },
      { grouping: 'session', range: '5D', interval: 'minute' }
    ],
    [
      'naming a line asks for the overlay',
      { across: ['mean'] },
      fiveDay,
      { across: ['mean'], grouping: 'session', range: '5D', interval: 'minute' }
    ],
    ['turning the overlay off leaves the range', { overlay: false }, fiveDay, { grouping: 'none' }],
    ['style alone changes only the style', { style: 'line' }, fiveDay, { style: 'line' }]
  ] as const)('%s', (_, change, current, expected) => {
    expect(chartChange(change, current)).toEqual(expected)
  })
})

describe('intradayRange', () => {
  it('draws from streamed bars only when the interval says minutes', () => {
    expect(intradayRange({ ...DEFAULT_CHART, range: '5D', interval: 'minute' })?.period).toBe('5m')
    // Charts saved before Phase 2 showed five daily bars for 5D.
    expect(intradayRange({ ...DEFAULT_CHART, range: '5D', interval: 'day' })).toBeNull()
    expect(intradayRange({ ...DEFAULT_CHART, range: '6M', interval: 'minute' })).toBeNull()
  })
})
