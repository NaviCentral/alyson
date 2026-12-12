import type { Balance, Position } from '../../shared/broker'
import { TastytradeError, type TastytradeClient } from './client'

// Balances and positions over REST. Checked against developer.tastytrade.com on 2026-12-11:
// openapi/balances-and-positions.yaml, docs/concepts/positions-and-balances.md, and
// reference/instruments/getInstrumentsEquityOptions.md for the streamer symbol lookup.

// Money, prices and quantities arrive as decimal strings; multipliers as integers.
export function decimal(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string' || !value.trim()) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function time(value: string | null | undefined): number | null {
  const ms = value ? Date.parse(value) : NaN
  return Number.isFinite(ms) ? ms : null
}

const accountPath = (account: string, rest: string): string =>
  `/accounts/${encodeURIComponent(account)}/${rest}`

// GET /accounts/{account_number}/balances: one object, not a list.
export interface AccountBalance {
  'net-liquidating-value'?: string | null
  'cash-balance'?: string | null
  'equity-buying-power'?: string | null
  'derivative-buying-power'?: string | null
  'updated-at'?: string | null
}

export function toBalance(account: string, data: AccountBalance): Balance {
  return {
    account,
    netLiquidatingValue: decimal(data['net-liquidating-value']),
    cash: decimal(data['cash-balance']),
    equityBuyingPower: decimal(data['equity-buying-power']),
    derivativeBuyingPower: decimal(data['derivative-buying-power']),
    updatedAt: time(data['updated-at'])
  }
}

export async function readBalances(client: TastytradeClient, account: string): Promise<Balance> {
  client.hide(account)
  const data = await client.get<AccountBalance>(accountPath(account, 'balances'))
  return toBalance(account, data)
}

// One item of GET /accounts/{account_number}/positions.
export interface CurrentPosition {
  'account-number'?: string
  symbol: string
  'instrument-type': string
  'underlying-symbol'?: string | null
  quantity: string
  // Long, Short or Zero.
  'quantity-direction'?: string | null
  multiplier?: number | string | null
  'average-open-price'?: string | null
  'close-price'?: string | null
  'average-daily-market-close-price'?: string | null
  // Only with include-marks. mark-price is the price of one unit; mark looks to be the whole
  // position's value, so it is not used.
  mark?: string | null
  'mark-price'?: string | null
}

export const EQUITY = 'Equity'
export const EQUITY_OPTION = 'Equity Option'

// Open positions with a signed quantity. Option streamer symbols are filled in by readPositions.
export function toPositions(account: string, items: readonly CurrentPosition[]): Position[] {
  const positions: Position[] = []
  for (const item of items) {
    const raw = decimal(item.quantity) ?? 0
    const direction = item['quantity-direction']
    if (raw === 0 || direction === 'Zero') continue
    // The docs leave open whether a short's quantity comes back negative, so the side is taken
    // from quantity-direction and the quantity's own sign only when that is missing.
    const sign = direction === 'Short' ? -1 : direction === 'Long' ? 1 : Math.sign(raw)
    const type = item['instrument-type']
    positions.push({
      account,
      symbol: item.symbol,
      streamerSymbol: type === EQUITY ? item.symbol : null,
      underlying: item['underlying-symbol']?.trim() || item.symbol,
      instrumentType: type,
      quantity: sign * Math.abs(raw),
      multiplier: decimal(item.multiplier) || 1,
      // Zero when missing, which the panel shows as no cost basis rather than a gain.
      averageOpenPrice: decimal(item['average-open-price']) ?? 0,
      // The base for the day's gain: yesterday's close for what was held overnight, and the
      // opening price for what was bought or sold today, which close-price alone would miss.
      closePrice: decimal(item['average-daily-market-close-price']) ?? decimal(item['close-price']),
      mark: decimal(item['mark-price'])
    })
  }
  return positions
}

// GET /instruments/equity-options takes `symbol[]`; this many keeps the URL short.
export const LOOKUP_BATCH = 50

interface EquityOptionItem {
  symbol: string
  'streamer-symbol'?: string | null
}

// OCC symbol to DXLink streamer symbol. A contract's streamer symbol never changes, so answers
// are kept for the life of the process; null marks one Tastytrade did not return.
export type StreamerCache = Map<string, string | null>
const streamerCache: StreamerCache = new Map()

// Looks up the option symbols not yet in the cache, in batches. A failed lookup leaves those
// symbols without a live price rather than failing the positions; only refused credentials
// are passed on, so the session can stop.
export async function lookupStreamerSymbols(
  client: TastytradeClient,
  symbols: readonly string[],
  cache: StreamerCache = streamerCache
): Promise<StreamerCache> {
  const missing = [...new Set(symbols)].filter((s) => !cache.has(s))
  for (let i = 0; i < missing.length; i += LOOKUP_BATCH) {
    const batch = missing.slice(i, i + LOOKUP_BATCH)
    try {
      const data = await client.get<{ items?: EquityOptionItem[] }>('/instruments/equity-options', {
        symbol: batch
      })
      const found = new Map(
        (data.items ?? []).map((item) => [item.symbol, item['streamer-symbol']])
      )
      for (const symbol of batch) cache.set(symbol, found.get(symbol) || null)
    } catch (error) {
      if (!(error instanceof TastytradeError) || error.kind === 'rejected') throw error
      // A request Tastytrade refuses will not work on the next refresh either; a network or
      // server failure might.
      if (error.kind === 'failed') for (const symbol of batch) cache.set(symbol, null)
    }
  }
  return cache
}

export async function readPositions(
  client: TastytradeClient,
  account: string,
  cache: StreamerCache = streamerCache
): Promise<Position[]> {
  client.hide(account)
  const data = await client.get<{ items?: CurrentPosition[] }>(accountPath(account, 'positions'), {
    'include-marks': true
  })
  const items = data.items ?? []
  for (const item of items) client.hide(item['account-number'] ?? '')
  const positions = toPositions(account, items)
  const options = positions.filter((p) => p.instrumentType === EQUITY_OPTION).map((p) => p.symbol)
  if (!options.length) return positions
  const streamers = await lookupStreamerSymbols(client, options, cache)
  return positions.map((p) =>
    p.instrumentType === EQUITY_OPTION
      ? { ...p, streamerSymbol: streamers.get(p.symbol) ?? null }
      : p
  )
}
