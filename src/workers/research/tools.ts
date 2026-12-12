import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import type { CandlePeriod } from '../../shared/broker'
import { RANGES, type Range } from '../../shared/chart'
import { libraryNameProblem, macroStepsProblem } from '../../shared/commands'
import { checkItemShape, type LibraryItem, type NewLibraryItem } from '../../shared/library'
import { addDays, easternParts, weekday } from '../../shared/market'
import { closesIn } from '../../shared/quotes'
import type { ServiceAsks } from '../../shared/services'
import type { MethodName } from '../../shared/worker'
import { readBars, type DailyBarsService } from '../bars'
import { listLibrary } from '../libraryStore'
import {
  findExpiration,
  shapeChain,
  shapeDailyBars,
  shapeIntradayBars,
  shapeOptionQuotes,
  shapePortfolio,
  shapeQuotes,
  strikesNear,
  underlyingPrice
} from './shape'

// The app's own tools for the research conversation, served in-process to the Agent SDK. They
// only read: market data, daily history and the portfolio. The one that looks like a write,
// propose_library_item, only shows a card; the user saves it, through the Library's own checks.

type Sdk = typeof import('@anthropic-ai/claude-agent-sdk')
type CallToolResult = Awaited<ReturnType<Parameters<Sdk['tool']>[3]>>

export type Ask = <K extends MethodName<ServiceAsks>>(
  method: K,
  ...params: Parameters<ServiceAsks[K]>
) => Promise<Awaited<ReturnType<ServiceAsks[K]>>>

export interface ToolContext {
  db: () => DatabaseSync
  dailyBars: DailyBarsService
  ask: Ask
  now(): number
  // Shows a proposal card in the reply.
  propose(item: NewLibraryItem, why: string): void
}

export const SERVER = 'alyson'

// Each tool's name, and what its chip in the panel calls it.
export const APP_TOOLS = {
  quotes: 'Quotes',
  daily_bars: 'Daily bars',
  intraday_bars: 'Intraday bars',
  option_chain: 'Option chain',
  option_quotes: 'Option quotes',
  portfolio: 'Portfolio',
  propose_library_item: 'Proposal'
} as const

export const appToolName = (name: keyof typeof APP_TOOLS): string => `mcp__${SERVER}__${name}`

const SYMBOL = /^[A-Z][A-Z0-9./-]{0,11}$/
const MAX_SYMBOLS = 25
const MAX_PROPOSALS = 5
// How long a daily-bars request waits for Massive, which allows 5 requests a minute on the plan.
const BARS_WAIT_MS = 20_000
const ASK_WAIT_MS = 30_000

// Maximum days of intraday bars by period, so a request stays a few hundred bars.
const INTRADAY_DAYS: Record<Exclude<CandlePeriod, '1d'>, number> = {
  '1m': 2,
  '5m': 5,
  '15m': 10,
  '30m': 10,
  '1h': 10
}

const text = (value: string): CallToolResult => ({ content: [{ type: 'text', text: value }] })
const failure = (value: string): CallToolResult => ({
  content: [{ type: 'text', text: value }],
  isError: true
})

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

function symbolOf(input: string): string {
  const symbol = input.trim().toUpperCase().replace(/^\$/, '')
  if (!SYMBOL.test(symbol)) throw new Error(`"${input}" is not a symbol`)
  return symbol
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('The app did not answer in time')), ms)
  })
  return Promise.race([promise, late]).finally(() => clearTimeout(timer))
}

// Errors go back to Claude as the tool's result, so it can say what is missing or try again.
async function guarded(run: () => Promise<string>): Promise<CallToolResult> {
  try {
    return text(await run())
  } catch (error) {
    return failure(error instanceof Error ? error.message : String(error))
  }
}

// A proposed Library item, checked as the Library will check it when the user saves it: its
// shape, a free name that is no built-in code, and steps that parse. A string is why not.
export function checkProposal(
  input: unknown,
  library: readonly LibraryItem[]
): NewLibraryItem | string {
  const item = checkItemShape(input)
  if (typeof item === 'string') return item
  if (item.kind === 'layout') return 'Propose a macro or a chart template, not a layout'
  return (
    libraryNameProblem(item.name, library) ??
    (item.kind === 'macro' ? macroStepsProblem(item.steps, item.params, library) : null) ??
    item
  )
}

// Midnight Eastern, near enough, at the start of the `days` most recent weekdays.
export function intradayFrom(now: number, days: number): number {
  let date = easternParts(now).date
  let counted = weekday(date) === 0 || weekday(date) === 6 ? 0 : 1
  while (counted < days) {
    date = addDays(date, -1)
    if (weekday(date) !== 0 && weekday(date) !== 6) counted++
  }
  // 04:00 UTC is midnight in summer and 23:00 the evening before in winter; an extra hour of
  // overnight trading does no harm.
  return Date.parse(`${date}T04:00:00Z`)
}

async function dailyBars(ctx: ToolContext, symbol: string, range: Range): Promise<string> {
  const until = ctx.now() + BARS_WAIT_MS
  let result = ctx.dailyBars.get(symbol, range, { urgent: true })
  while (
    (result.status.state === 'queued' || result.status.state === 'loading') &&
    ctx.now() < until
  ) {
    await sleep(500)
    result = ctx.dailyBars.get(symbol, range)
  }
  const bars = result.bars.slice(result.start)
  const { status } = result
  if (status.state === 'no-key' && !bars.length) {
    throw new Error('Daily bars need a Massive key, which the owner adds in Settings → Data')
  }
  if (status.state === 'error' && !bars.length) throw new Error(status.message)
  const stale =
    status.state === 'fresh'
      ? ''
      : status.state === 'error'
        ? `\nThe latest sessions could not be fetched (${status.message}); these are cached.`
        : '\nNewer sessions are still being fetched from Massive; these are cached.'
  if (!bars.length && stale) return `No daily bars for ${symbol} yet: still fetching. Try again.`
  return shapeDailyBars(symbol, range, bars) + stale
}

export const toolSummary = (name: string, input: Record<string, unknown>): string => {
  const s = (v: unknown): string => (typeof v === 'string' ? v : '')
  switch (name) {
    case 'quotes':
      return Array.isArray(input.symbols) ? input.symbols.map(String).join(', ') : ''
    case 'daily_bars':
      return `${s(input.symbol)} ${s(input.range)}`.trim()
    case 'intraday_bars':
      return `${s(input.symbol)} ${s(input.period)}`.trim()
    case 'option_chain':
      return s(input.symbol)
    case 'option_quotes':
      return `${s(input.symbol)} ${s(input.expiration) || 'nearest'}`.trim()
    case 'portfolio':
      return 'Balances and positions'
    case 'propose_library_item': {
      const item = input.item as Record<string, unknown> | undefined
      return s(item?.name).toUpperCase()
    }
    case 'WebSearch':
      return s(input.query)
    case 'WebFetch':
      try {
        return new URL(s(input.url)).hostname.replace(/^www\./, '')
      } catch {
        return s(input.url)
      }
    default:
      return ''
  }
}

const derivedLine = z.object({
  kind: z.enum(['sma', 'ema', 'vwap', 'median', 'mean', 'band']),
  length: z.number().int().optional().describe('Bars, for sma, ema and band (2 to 400)'),
  width: z.number().optional().describe('Standard deviations, for band (up to 5)')
})

const libraryItem = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('macro'),
    name: z.string(),
    description: z.string().describe('One short sentence'),
    params: z.array(z.object({ name: z.string(), kind: z.enum(['symbol', 'value']) })),
    steps: z.array(z.string()).describe('Commands as typed in the command bar, in order')
  }),
  z.object({
    kind: z.literal('chart'),
    name: z.string(),
    description: z.string().describe('One short sentence'),
    chart: z.object({
      range: z.enum(RANGES),
      interval: z.enum(['day', 'minute']).describe('minute only for 1D and 5D'),
      grouping: z.enum(['none', 'session']).describe('session overlays 5D minute bars by day'),
      style: z.enum(['candle', 'line']),
      derived: z.array(derivedLine),
      across: z
        .array(z.enum(['median', 'mean']))
        .optional()
        .describe('Lines across overlaid sessions')
    })
  })
])

export function appServer(sdk: Sdk, ctx: ToolContext): ReturnType<Sdk['createSdkMcpServer']> {
  const { tool } = sdk
  let proposals = 0
  const ask: Ask = (method, ...params) => withTimeout(ctx.ask(method, ...params), ASK_WAIT_MS)

  return sdk.createSdkMcpServer({
    name: SERVER,
    version: '1.0.0',
    alwaysLoad: true,
    tools: [
      tool(
        'quotes',
        'Live quotes for up to 25 US stocks or ETFs: the latest trade in any session with its time and session, the change from the last regular close, bid and ask, and the day open, high, low and volume.',
        { symbols: z.array(z.string()).min(1).max(MAX_SYMBOLS) },
        ({ symbols }) =>
          guarded(async () => {
            const asked = [...new Set(symbols.map(symbolOf))]
            const quotes = await ask('quotes', asked)
            const db = ctx.db()
            return shapeQuotes(asked, quotes, ctx.now(), (symbol) =>
              closesIn(readBars(db, symbol, '1M', 0).bars)
            )
          })
      ),
      tool(
        'daily_bars',
        'Daily bars (regular sessions) for a US stock or ETF from Massive, up to two years back, with a summary of the change, high and low. Ranges over about eight months are listed by week.',
        { symbol: z.string(), range: z.enum(RANGES) },
        ({ symbol, range }) => guarded(() => dailyBars(ctx, symbolOf(symbol), range))
      ),
      tool(
        'intraday_bars',
        'Streamed intraday bars for a US stock or ETF over the last few weekdays, every session included, times Eastern. Up to 2 days of 1m bars, 5 of 5m, 10 of the others.',
        {
          symbol: z.string(),
          period: z.enum(['1m', '5m', '15m', '30m', '1h']),
          days: z.number().int().min(1).max(10).optional().describe('Weekdays back, today included')
        },
        ({ symbol, period, days }) =>
          guarded(async () => {
            const name = symbolOf(symbol)
            const span = Math.min(days ?? 1, INTRADAY_DAYS[period])
            const from = intradayFrom(ctx.now(), span)
            const { bars, complete } = await ask('candles', name, period, from)
            return shapeIntradayBars(name, period, bars, complete)
          })
      ),
      tool(
        'option_chain',
        "A stock or ETF's option expirations with their strike ranges, without prices. Use option_quotes for prices and greeks.",
        { symbol: z.string() },
        ({ symbol }) => guarded(async () => shapeChain(await ask('chain', symbolOf(symbol))))
      ),
      tool(
        'option_quotes',
        'Bid, ask, delta, theta and implied volatility for calls and puts at the strikes nearest the underlying price, for one expiration (the nearest if none is given).',
        {
          symbol: z.string(),
          expiration: z.string().optional().describe('YYYY-MM-DD, from option_chain'),
          strikes: z.number().int().min(2).max(30).optional().describe('How many, default 12')
        },
        ({ symbol, expiration, strikes }) =>
          guarded(async () => {
            const name = symbolOf(symbol)
            const chain = await ask('chain', name)
            const found = findExpiration(chain, expiration)
            if (typeof found === 'string') throw new Error(found)
            const [quote] = await ask('quotes', [name]).catch(() => [])
            const price = underlyingPrice(quote)
            const near = strikesNear(found.strikes, price, strikes ?? 12)
            const data = await ask(
              'options',
              near.flatMap((s) => [s.callStreamer, s.putStreamer])
            )
            return shapeOptionQuotes(name, found, price, near, data.quotes, data.greeks)
          })
      ),
      tool(
        'portfolio',
        "The owner's accounts with balances and positions, each with the broker's mark and its day and open profit and loss. Accounts are named by nickname and the last four characters of their number.",
        {},
        () => guarded(async () => shapePortfolio(await ask('portfolio')))
      ),
      tool(
        'propose_library_item',
        "Show the owner a macro or chart template they can save to the app's Library. It is checked first: a result that is an error says what to fix. It is never saved by this tool.",
        {
          item: libraryItem,
          why: z.string().describe('One or two sentences on what it is for')
        },
        ({ item, why }) =>
          guarded(async () => {
            if (proposals >= MAX_PROPOSALS)
              throw new Error('That is enough proposals for one reply')
            const checked = checkProposal(item, listLibrary(ctx.db()))
            if (typeof checked === 'string') throw new Error(`Not shown: ${checked}`)
            proposals++
            ctx.propose(checked, why.trim().slice(0, 500))
            return `Shown to the owner as a card for ${checked.name}. It is not saved: the owner saves it from the panel if they want it.`
          })
      )
    ]
  })
}
