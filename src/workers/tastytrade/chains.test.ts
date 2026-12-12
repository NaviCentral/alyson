import { describe, expect, it } from 'vitest'
import { readChain, streamerSymbol, toChain, type NestedChain, type NestedStrike } from './chains'
import { TastytradeError, type TastytradeClient } from './client'

// Made-up chains in the shape of GET /option-chains/{symbol}/nested.

const strike = (price: string, occStrike: string, date = '270115'): NestedStrike => ({
  'strike-price': price,
  call: `XYZ   ${date}C${occStrike}`,
  'call-streamer-symbol': `.XYZ${date}C${Number(price)}`,
  put: `XYZ   ${date}P${occStrike}`,
  'put-streamer-symbol': `.XYZ${date}P${Number(price)}`
})

const XYZ: NestedChain = {
  'underlying-symbol': 'XYZ',
  'root-symbol': 'XYZ',
  'option-chain-type': 'Standard',
  'shares-per-contract': 100,
  expirations: [
    {
      'expiration-type': 'Regular',
      'expiration-date': '2027-01-15',
      'days-to-expiration': 35,
      'settlement-type': 'PM',
      strikes: [
        strike('105.0', '00105000'),
        strike('97.5', '00097500'),
        strike('100.0', '00100000')
      ]
    },
    {
      'expiration-type': 'Weekly',
      'expiration-date': '2026-12-18',
      'days-to-expiration': 7,
      'settlement-type': 'PM',
      strikes: [strike('100.0', '00100000', '261218')]
    }
  ]
}

describe('option chain mapping', () => {
  it('reads decimal strings and sorts expirations by date and strikes by price', () => {
    const chain = toChain('XYZ', [XYZ], '2026-12-11')
    expect(chain.multiplier).toBe(100)
    expect(chain.expirations.map((e) => [e.date, e.daysToExpiration, e.type])).toEqual([
      ['2026-12-18', 7, 'Weekly'],
      ['2027-01-15', 35, 'Regular']
    ])
    expect(chain.expirations[1].strikes).toEqual([
      {
        strike: 97.5,
        call: 'XYZ   270115C00097500',
        put: 'XYZ   270115P00097500',
        callStreamer: '.XYZ270115C97.5',
        putStreamer: '.XYZ270115P97.5'
      },
      expect.objectContaining({ strike: 100 }),
      expect.objectContaining({ strike: 105 })
    ])
  })

  it('leaves out adjusted chains when a standard one exists and merges standard roots', () => {
    const adjusted: NestedChain = {
      ...XYZ,
      'root-symbol': 'XYZ1',
      'option-chain-type': 'Non-standard',
      'shares-per-contract': 150
    }
    const weekly: NestedChain = {
      ...XYZ,
      'root-symbol': 'XYZW',
      expirations: [
        {
          'expiration-date': '2027-01-15',
          'days-to-expiration': 35,
          'settlement-type': 'PM',
          strikes: [strike('100', '00100000')]
        }
      ]
    }
    const am = { ...XYZ, expirations: [{ ...XYZ.expirations![0], 'settlement-type': 'AM' }] }
    const chain = toChain('XYZ', [adjusted, weekly, am], '2026-12-11')
    expect(chain.multiplier).toBe(100)
    expect(chain.expirations.map((e) => `${e.date} ${e.settlement}`)).toEqual([
      '2027-01-15 AM',
      '2027-01-15 PM'
    ])
  })

  it('uses an adjusted chain when it is the only one', () => {
    const only = { ...XYZ, 'option-chain-type': 'Non-standard', 'shares-per-contract': 150 }
    expect(toChain('XYZ', [only], '2026-12-11').multiplier).toBe(150)
  })

  it('derives missing streamer symbols and skips strikes it cannot read', () => {
    const chain = toChain(
      'XYZ',
      [
        {
          'option-chain-type': 'Standard',
          expirations: [
            {
              'expiration-date': '2027-01-15',
              strikes: [
                {
                  'strike-price': '102.5',
                  call: 'XYZ   270115C00102500',
                  put: 'XYZ   270115P00102500'
                },
                {
                  'strike-price': 'n/a',
                  call: 'XYZ   270115C00000000',
                  put: 'XYZ   270115P00000000'
                },
                { 'strike-price': '110', call: 'XYZ   270115C00110000' }
              ]
            },
            { 'expiration-date': '2027-02-19', strikes: [] }
          ]
        }
      ],
      '2026-12-11'
    )
    expect(chain.expirations).toHaveLength(1)
    expect(chain.expirations[0].daysToExpiration).toBe(35)
    expect(chain.expirations[0].strikes).toEqual([
      {
        strike: 102.5,
        call: 'XYZ   270115C00102500',
        put: 'XYZ   270115P00102500',
        callStreamer: '.XYZ270115C102.5',
        putStreamer: '.XYZ270115P102.5'
      }
    ])
  })

  it.each([
    ['SPY   260116C00600000', '.SPY260116C600'],
    ['SPXW  261218P05025500', '.SPXW261218P5025.5'],
    ['AB    270115C00000500', '.AB270115C0.5'],
    ['XYZ   270115C01050550', '.XYZ270115C1050.55'],
    ['not an option', null]
  ])('streamer symbol for %j', (occ, streamer) => {
    expect(streamerSymbol(occ)).toBe(streamer)
  })
})

describe('reading a chain', () => {
  const client = (get: (path: string) => Promise<unknown>): TastytradeClient =>
    ({ get }) as unknown as TastytradeClient

  it('asks for the nested chain with the symbol encoded', async () => {
    const paths: string[] = []
    const chain = await readChain(
      client(async (path) => {
        paths.push(path)
        return { items: [XYZ] }
      }),
      'BRK/B'
    )
    expect(paths).toEqual(['/option-chains/BRK%2FB/nested'])
    expect(chain.underlying).toBe('BRK/B')
    expect(chain.expirations).toHaveLength(2)
  })

  it('treats a 404 as a symbol without options', async () => {
    const missing = client(async () => {
      throw new TastytradeError('Tastytrade says: not found', 'failed', 404)
    })
    await expect(readChain(missing, 'ZZZZ')).resolves.toEqual({
      underlying: 'ZZZZ',
      multiplier: 100,
      expirations: []
    })
  })

  it('passes other failures on', async () => {
    const down = client(async () => {
      throw new TastytradeError('Tastytrade says: unavailable', 'unavailable', 503)
    })
    await expect(readChain(down, 'XYZ')).rejects.toMatchObject({ kind: 'unavailable' })
  })
})
