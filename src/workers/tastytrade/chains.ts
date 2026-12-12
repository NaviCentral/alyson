import type { OptionChain, OptionExpiration, OptionStrike } from '../../shared/broker'
import { easternParts } from '../../shared/market'
import { TastytradeError, type TastytradeClient } from './client'

// GET /option-chains/{symbol}/nested (openapi/instruments.yaml, NestedOptionChainSerializer,
// checked 2026-12-11). Decimals arrive as strings. No field is marked required. The chain carries
// no prices or greeks: those stream over DXLink by each option's streamer symbol.
export interface NestedStrike {
  'strike-price'?: string
  call?: string
  'call-streamer-symbol'?: string
  put?: string
  'put-streamer-symbol'?: string
}

export interface NestedExpiration {
  'expiration-type'?: string
  'expiration-date'?: string
  'days-to-expiration'?: number
  'settlement-type'?: string
  strikes?: NestedStrike[]
}

export interface NestedChain {
  'underlying-symbol'?: string
  'root-symbol'?: string
  'option-chain-type'?: string
  'shares-per-contract'?: number
  expirations?: NestedExpiration[]
}

const DAY_MS = 86_400_000

// OCC 'SPY   260116C00600500' as DXLink names it: '.SPY260116C600.5'.
export function streamerSymbol(occ: string): string | null {
  const match = /^(\S{1,6}) *(\d{6})([CP])(\d{8})$/.exec(occ)
  return match ? `.${match[1]}${match[2]}${match[3]}${Number(match[4]) / 1000}` : null
}

function toStrike(s: NestedStrike): OptionStrike | null {
  const strike = Number(s['strike-price'])
  if (!s['strike-price'] || !Number.isFinite(strike) || !s.call || !s.put) return null
  const callStreamer = s['call-streamer-symbol'] || streamerSymbol(s.call)
  const putStreamer = s['put-streamer-symbol'] || streamerSymbol(s.put)
  if (!callStreamer || !putStreamer) return null
  return { strike, call: s.call, put: s.put, callStreamer, putStreamer }
}

function toExpiration(e: NestedExpiration, today: string): OptionExpiration | null {
  const date = e['expiration-date']
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  const strikes = (e.strikes ?? [])
    .map(toStrike)
    .filter((s) => s !== null)
    .sort((a, b) => a.strike - b.strike)
  return {
    date,
    daysToExpiration:
      e['days-to-expiration'] ?? Math.round((Date.parse(date) - Date.parse(today)) / DAY_MS),
    type: e['expiration-type'] ?? '',
    settlement: e['settlement-type'] ?? '',
    strikes
  }
}

// `today` is the Eastern date, used only if Tastytrade leaves out days to expiration.
export function toChain(
  underlying: string,
  chains: readonly NestedChain[],
  today: string
): OptionChain {
  // A symbol can have several chains. After a split or merger the adjusted ones are
  // 'Non-standard' and deliver something other than the usual shares, so they are left out
  // when a standard one exists. Several standard chains (SPX and SPXW) are one chain to the user.
  const standard = chains.filter((c) => c['option-chain-type'] === 'Standard')
  const used = standard.length ? standard : chains.slice(0, 1)
  const expirations = used
    .flatMap((c) => c.expirations ?? [])
    .map((e) => toExpiration(e, today))
    .filter((e) => e !== null)
    .filter((e) => e.strikes.length > 0)
    .sort((a, b) => a.date.localeCompare(b.date) || a.settlement.localeCompare(b.settlement))
  return { underlying, multiplier: used[0]?.['shares-per-contract'] ?? 100, expirations }
}

export async function readChain(client: TastytradeClient, symbol: string): Promise<OptionChain> {
  const today = easternParts(Date.now()).date
  try {
    const data = await client.get<{ items?: NestedChain[] }>(
      `/option-chains/${encodeURIComponent(symbol)}/nested`
    )
    return toChain(symbol, data?.items ?? [], today)
  } catch (error) {
    // Tastytrade answers 404 for a symbol without options; that is an answer, not a failure.
    if (error instanceof TastytradeError && error.status === 404) return toChain(symbol, [], today)
    throw error
  }
}
