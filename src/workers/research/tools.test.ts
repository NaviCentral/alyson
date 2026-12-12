import { describe, expect, it } from 'vitest'
import type { LibraryItem } from '../../shared/library'
import { checkProposal, intradayFrom, toolSummary } from './tools'

const LIBRARY: LibraryItem[] = [
  {
    id: '1',
    kind: 'macro',
    name: 'MORNING',
    description: '',
    params: [],
    steps: ['SPY C 5D OVER'],
    createdAt: 0,
    updatedAt: 0
  }
]

const macro = (fields: Record<string, unknown>): Record<string, unknown> => ({
  kind: 'macro',
  name: 'OPENER',
  description: 'Look at the open',
  params: [{ name: 'symbol', kind: 'symbol' }],
  steps: ['$1 C 5D OVER', '$1 OC'],
  ...fields
})

describe('checkProposal', () => {
  it('accepts a macro whose steps parse, normalising its name', () => {
    expect(checkProposal(macro({ name: 'opener' }), LIBRARY)).toEqual({
      kind: 'macro',
      name: 'OPENER',
      description: 'Look at the open',
      params: [{ name: 'symbol', kind: 'symbol' }],
      steps: ['$1 C 5D OVER', '$1 OC']
    })
  })

  it('accepts a chart template', () => {
    const chart = {
      range: '5D',
      interval: 'minute',
      grouping: 'session',
      style: 'candle',
      derived: [],
      across: ['median']
    }
    const item = checkProposal({ kind: 'chart', name: 'FIVE', description: '', chart }, LIBRARY)
    expect(item).toMatchObject({ kind: 'chart', name: 'FIVE', chart })
  })

  it('refuses what the Library would refuse when saving', () => {
    expect(checkProposal(macro({ name: 'MORNING' }), LIBRARY)).toMatch(/already in the Library/)
    expect(checkProposal(macro({ name: 'C' }), LIBRARY)).toMatch(/A name is 2 to 16/)
    expect(checkProposal(macro({ name: 'OC' }), LIBRARY)).toMatch(/built-in command/)
    expect(checkProposal(macro({ steps: ['$1 BUY 100'] }), LIBRARY)).toMatch(/"\$1 BUY 100"/)
    expect(checkProposal(macro({ steps: ['$2 C 1Y'] }), LIBRARY)).toMatch(/parameter/)
    expect(checkProposal(macro({ steps: ['MORNING'] }), LIBRARY)).toMatch(/in the Library/)
    expect(checkProposal(macro({ steps: ['MACRO KEEP 2'] }), LIBRARY)).toMatch(/cannot save/)
    expect(
      checkProposal({ kind: 'chart', name: 'BAD', description: '', chart: {} }, LIBRARY)
    ).toMatch(/Not a chart/)
  })

  it('leaves layouts to the Library panel', () => {
    expect(
      checkProposal({ kind: 'layout', name: 'DESK', description: '', module: 'study' }, LIBRARY)
    ).toEqual(expect.any(String))
  })
})

describe('intradayFrom', () => {
  const at = (iso: string): number => Date.parse(iso)

  it('starts at the beginning of today for one day', () => {
    // Friday 2026-12-11, 15:00 ET.
    expect(intradayFrom(at('2026-12-11T20:00:00Z'), 1)).toBe(at('2026-12-11T04:00:00Z'))
  })

  it('counts weekdays back over a weekend', () => {
    // Monday 2026-12-14, 10:00 ET: two weekdays are Friday and Monday.
    expect(intradayFrom(at('2026-12-14T15:00:00Z'), 2)).toBe(at('2026-12-11T04:00:00Z'))
    // Sunday: the one weekday is Friday.
    expect(intradayFrom(at('2026-12-13T15:00:00Z'), 1)).toBe(at('2026-12-11T04:00:00Z'))
  })
})

describe('toolSummary', () => {
  it('says what each tool asked for', () => {
    expect(toolSummary('quotes', { symbols: ['SPY', 'QQQ'] })).toBe('SPY, QQQ')
    expect(toolSummary('option_quotes', { symbol: 'SPY' })).toBe('SPY nearest')
    expect(toolSummary('WebFetch', { url: 'https://www.sec.gov/edgar' })).toBe('sec.gov')
    expect(toolSummary('propose_library_item', { item: { name: 'opener' } })).toBe('OPENER')
  })
})
