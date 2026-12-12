import { describeRule, type AlertRule, type NewAlertRule } from './alerts'
import { RANGES, chartChange, type ChartStyle, type Range, type SessionLine } from './chart'
import {
  TEXT_SIZES,
  type Action,
  type LayoutKey,
  type ModuleId,
  type TextSize,
  type ThemeChoice,
  type WindowId,
  type WindowState
} from './state'

export interface CommandContext {
  window: WindowId
  state: WindowState
  // The chart panel the command applies to, if the focused module has one.
  chart: { key: LayoutKey; panelId: string } | null
}

export interface Outcome {
  actions: Action[]
  ui?: 'settings' | 'help'
  // Saved by the main process, outside the app state.
  alert?: NewAlertRule
}

type Value = string | number | boolean
type Args = Record<string, Value>

export interface ArgValue {
  token: string
  aliases?: string[]
  about: string
}

export interface ArgSpec {
  name: string
  required?: boolean
  // What completion offers and help lists.
  values: ArgValue[]
  // Returns the parsed value, or undefined if the token is not this argument.
  parse(token: string): Value | undefined
}

export interface CommandSpec {
  id: string
  // The first code is canonical and shown in help; the rest are accepted too.
  codes: string[]
  takesSymbol: boolean
  summary: string
  args: ArgSpec[]
  example: string
  describe(symbol: string | null, args: Args): string
  run(symbol: string | null, args: Args, ctx: CommandContext): Outcome
}

const RANGE_NAMES: Record<string, string> = {
  D: 'day',
  M: 'month',
  Y: 'year'
}

const describeRange = (r: string): string => {
  if (r === 'YTD') return 'year to date'
  const n = Number(r.slice(0, -1))
  const unit = RANGE_NAMES[r.slice(-1)]
  return `${n} ${unit}${n === 1 ? '' : 's'}`
}

// The first token for each value is the one completion and help show; later ones are aliases.
function oneOf<T extends string>(
  name: string,
  map: Record<string, T>,
  about: Partial<Record<T, string>> = {}
): ArgSpec {
  const values = new Map<T, ArgValue>()
  for (const [token, value] of Object.entries(map)) {
    const known = values.get(value)
    if (known) known.aliases = [...(known.aliases ?? []), token]
    else values.set(value, { token, about: about[value] ?? value.replace('-', ' ') })
  }
  return { name, values: [...values.values()], parse: (token) => map[token] }
}

const theme = oneOf<ThemeChoice>(
  'theme',
  {
    DARK: 'dark',
    LIGHT: 'light',
    COLORBLIND: 'colorblind',
    CB: 'colorblind',
    'HIGH-CONTRAST': 'high-contrast',
    HIGHCONTRAST: 'high-contrast',
    HC: 'high-contrast',
    SYSTEM: 'system',
    AUTO: 'system'
  },
  { system: 'follow the system' }
)

const textSize = oneOf<TextSize | '+' | '-'>(
  'size',
  { '+': '+', '-': '-', ...Object.fromEntries(TEXT_SIZES.map((s) => [s.toUpperCase(), s])) },
  { '+': 'one step bigger', '-': 'one step smaller' }
)

const range: ArgSpec = {
  name: 'range',
  values: RANGES.map((r) => ({ token: r, about: describeRange(r) })),
  parse: (t) => ((RANGES as readonly string[]).includes(t) ? t : undefined)
}

const style = oneOf<ChartStyle>(
  'style',
  { CANDLE: 'candle', CANDLES: 'candle', LINE: 'line' },
  { candle: 'candlesticks' }
)

const overlay = oneOf<'on' | 'off'>(
  'overlay',
  { OVER: 'on', OVERLAY: 'on', OVERLAID: 'on', NOOVER: 'off', NOOVERLAY: 'off' },
  { on: 'sessions over each other', off: 'sessions one after another' }
)

const across = oneOf<SessionLine>(
  'across',
  { MED: 'median', MEDIAN: 'median', MEAN: 'mean', AVG: 'mean', AVERAGE: 'mean' },
  { median: 'median across sessions', mean: 'mean across sessions' }
)

const module = (required = false): ArgSpec => ({
  ...oneOf<ModuleId>('module', { TRADE: 'trade', STUDY: 'study' }),
  required
})

// An overlay with no line named draws the median, so SPY C 5D OVER is the plan's "last five
// days overlaid with a median line" whatever the chart showed before.
const chartArgs = (args: Args): ReturnType<typeof chartChange> =>
  chartChange({
    range: args.range as Range | undefined,
    style: args.style as ChartStyle | undefined,
    overlay: args.overlay === undefined ? undefined : args.overlay === 'on',
    across: args.across
      ? [args.across as SessionLine]
      : args.overlay === 'on'
        ? ['median']
        : undefined
  })

const focus = (symbol: string | null, ctx: CommandContext): Action[] =>
  symbol ? [{ type: 'focusSymbol', window: ctx.window, symbol }] : []

const showModule = (m: ModuleId, ctx: CommandContext): Action[] => [
  { type: 'showModule', window: ctx.window, module: m },
  { type: 'setView', window: ctx.window, view: 'single' }
]

const condition = oneOf<AlertRule['condition']>(
  'condition',
  {
    ABOVE: 'above',
    '>': 'above',
    '>=': 'above',
    OVER: 'above',
    BELOW: 'below',
    '<': 'below',
    '<=': 'below',
    UNDER: 'below'
  },
  { above: 'price rises to the level', below: 'price falls to the level' }
)

const level: ArgSpec = {
  name: 'level',
  // Any price, so there is nothing for completion to offer.
  values: [],
  parse: (t) => {
    const n = /^(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : 0
    return n > 0 ? n : undefined
  }
}

const basis = oneOf<AlertRule['price']>(
  'price',
  { LAST: 'last', MID: 'mid' },
  { last: 'last trade (the default)', mid: 'middle of the bid and ask' }
)

const repeat = oneOf(
  'repeat',
  { ONCE: 'once', REPEAT: 'repeat', EVERY: 'repeat' },
  { once: 'fire once, then switch off (the default)', repeat: 'fire on every crossing' }
)

export const FOCUS: CommandSpec = {
  id: 'focus',
  codes: [],
  takesSymbol: true,
  summary: 'Focus a symbol',
  args: [],
  example: 'AAPL',
  describe: (symbol) => `Focus ${symbol}`,
  run: (symbol, _, ctx) => ({ actions: focus(symbol, ctx) })
}

export const COMMANDS: CommandSpec[] = [
  {
    id: 'chart',
    codes: ['C', 'CHART', 'GP'],
    takesSymbol: true,
    summary: 'Chart a symbol',
    args: [range, style, overlay, across],
    example: 'AAPL C 6M',
    describe: (symbol, args) => {
      const chart = chartArgs(args)
      return [
        'Chart',
        symbol,
        chart.range && describeRange(chart.range),
        chart.style,
        chart.grouping === 'session' ? 'sessions overlaid' : args.overlay && 'not overlaid',
        chart.across?.join(' and ')
      ]
        .filter(Boolean)
        .join(' · ')
    },
    run: (symbol, args, ctx) => {
      const actions = focus(symbol, ctx)
      const chart = chartArgs(args)
      if (ctx.chart && Object.keys(chart).length) {
        actions.push({ type: 'updateChart', key: ctx.chart.key, panelId: ctx.chart.panelId, chart })
      }
      // The chart may share its tab group with the option chain.
      actions.push({ type: 'showPanel', window: ctx.window, panel: 'chart' })
      return { actions }
    }
  },
  {
    id: 'chain',
    // OMON is Bloomberg's option monitor.
    codes: ['OC', 'CHAIN', 'OMON'],
    takesSymbol: true,
    summary: 'Option chain for a symbol',
    args: [],
    example: 'AAPL OC',
    describe: (symbol) => ['Option chain', symbol].filter(Boolean).join(' · '),
    run: (symbol, _, ctx) => ({
      actions: [...focus(symbol, ctx), { type: 'showPanel', window: ctx.window, panel: 'chain' }]
    })
  },
  {
    id: 'trade',
    codes: ['TRADE'],
    takesSymbol: false,
    summary: 'Show the Trade module',
    args: [],
    example: 'TRADE',
    describe: () => 'Show Trade',
    run: (_, __, ctx) => ({ actions: showModule('trade', ctx) })
  },
  {
    id: 'study',
    codes: ['STUDY'],
    takesSymbol: false,
    summary: 'Show the Study module',
    args: [],
    example: 'STUDY',
    describe: () => 'Show Study',
    run: (_, __, ctx) => ({ actions: showModule('study', ctx) })
  },
  {
    id: 'view',
    codes: ['VIEW'],
    takesSymbol: false,
    summary: 'Show Trade, Study, or both side by side',
    args: [
      {
        ...oneOf(
          'view',
          { TRADE: 'trade', STUDY: 'study', SPLIT: 'split', BOTH: 'split' },
          { split: 'side by side' }
        ),
        required: true
      }
    ],
    example: 'VIEW SPLIT',
    describe: (_, args) => (args.view === 'split' ? 'Side by side' : `Show ${args.view}`),
    run: (_, args, ctx) => ({
      actions:
        args.view === 'split'
          ? [{ type: 'setView', window: ctx.window, view: 'split' }]
          : showModule(args.view as ModuleId, ctx)
    })
  },
  {
    id: 'detach',
    codes: ['DETACH'],
    takesSymbol: false,
    summary: 'Move a module into its own window',
    args: [module()],
    example: 'DETACH STUDY',
    describe: (_, args) => `Detach ${args.module ?? 'this module'}`,
    run: (_, args, ctx) => ({
      actions: [
        { type: 'detachModule', module: (args.module as ModuleId) ?? ctx.state.activeModule }
      ]
    })
  },
  {
    id: 'dock',
    codes: ['DOCK'],
    takesSymbol: false,
    summary: 'Put a detached module back in the main window',
    args: [module()],
    example: 'DOCK STUDY',
    describe: (_, args) => `Dock ${args.module ?? 'this module'}`,
    run: (_, args, ctx) => ({
      actions: [{ type: 'dockModule', module: (args.module as ModuleId) ?? ctx.state.activeModule }]
    })
  },
  {
    id: 'full',
    codes: ['FULL', 'FS'],
    takesSymbol: false,
    summary: 'Full screen on or off',
    args: [],
    example: 'FULL',
    describe: () => 'Toggle full screen',
    run: (_, __, ctx) => ({
      actions: [{ type: 'setFullScreen', window: ctx.window, fullScreen: !ctx.state.fullScreen }]
    })
  },
  {
    id: 'theme',
    codes: ['THEME'],
    takesSymbol: false,
    summary: 'Change the theme',
    args: [{ ...theme, required: true }],
    example: 'THEME LIGHT',
    describe: (_, args) => `Theme ${args.theme}`,
    run: (_, args) => ({ actions: [{ type: 'setTheme', theme: args.theme as ThemeChoice }] })
  },
  {
    id: 'text',
    codes: ['TEXT'],
    takesSymbol: false,
    summary: 'Change the text size',
    args: [{ ...textSize, required: true }],
    example: 'TEXT +',
    describe: (_, args) =>
      args.size === '+' ? 'Bigger text' : args.size === '-' ? 'Smaller text' : `Text ${args.size}`,
    run: (_, args) => ({
      actions: [
        args.size === '+' || args.size === '-'
          ? { type: 'stepTextSize', step: args.size === '+' ? 1 : -1 }
          : { type: 'setTextSize', size: args.size as TextSize }
      ]
    })
  },
  {
    id: 'bar',
    codes: ['BAR'],
    takesSymbol: false,
    summary: 'Hide the command bar',
    args: [],
    example: 'BAR',
    describe: () => 'Hide the command bar',
    run: (_, __, ctx) => ({
      actions: [{ type: 'setCommandBar', window: ctx.window, visible: false }]
    })
  },
  {
    id: 'settings',
    codes: ['SET', 'SETTINGS'],
    takesSymbol: false,
    summary: 'Open settings',
    args: [],
    example: 'SET',
    describe: () => 'Open settings',
    run: () => ({ actions: [], ui: 'settings' })
  },
  {
    id: 'help',
    codes: ['HELP', '?'],
    takesSymbol: false,
    summary: 'List commands',
    args: [],
    example: 'HELP',
    describe: () => 'List commands',
    run: () => ({ actions: [], ui: 'help' })
  },
  {
    id: 'alert',
    codes: ['ALERT', 'ALRT'],
    takesSymbol: true,
    summary: 'Alert when the price crosses a level (once, unless REPEAT)',
    args: [{ ...condition, required: true }, { ...level, required: true }, basis, repeat],
    example: 'SPY ALERT > 600',
    describe: (symbol, args) =>
      symbol
        ? [
            'Alert',
            describeRule({
              symbol,
              condition: args.condition as AlertRule['condition'],
              level: Number(args.level)
            }),
            args.price === 'mid' && 'mid',
            args.repeat === 'repeat' ? 'every crossing' : 'once'
          ]
            .filter(Boolean)
            .join(' · ')
        : 'An alert needs a symbol',
    run: (symbol, args, ctx) => {
      const target = symbol ?? ctx.state.focusedSymbol
      if (!target) return { actions: [] }
      return {
        actions: [],
        alert: {
          symbol: target,
          condition: args.condition as AlertRule['condition'],
          level: Number(args.level),
          price: (args.price as AlertRule['price'] | undefined) ?? 'last',
          once: args.repeat !== 'repeat'
        }
      }
    }
  },
  {
    id: 'alerts',
    codes: ['ALERTS'],
    takesSymbol: false,
    summary: 'Show the alerts',
    args: [],
    example: 'ALERTS',
    describe: () => 'Show the alerts',
    // The alerts panel lives in Trade; showPanel acts on the module in front.
    run: (_, __, ctx) => ({
      actions: [
        { type: 'showModule', window: ctx.window, module: 'trade' },
        { type: 'showPanel', window: ctx.window, panel: 'alerts' }
      ]
    })
  }
]

const BY_CODE = new Map(COMMANDS.flatMap((c) => c.codes.map((code) => [code, c] as const)))

const SYMBOL = /^[A-Z][A-Z0-9.-]{0,9}$/

const UNITS: Record<string, string> = {
  DAY: 'D',
  DAYS: 'D',
  MONTH: 'M',
  MONTHS: 'M',
  YEAR: 'Y',
  YEARS: 'Y'
}

// "6 months" becomes "6M"; a trailing GO, as typed on a Bloomberg keyboard, is ignored.
function tokenize(input: string): string[] {
  const raw = input.trim().toUpperCase().split(/\s+/).filter(Boolean)
  const tokens: string[] = []
  for (let i = 0; i < raw.length; i++) {
    const unit = UNITS[raw[i + 1]]
    if (/^\d+$/.test(raw[i]) && unit) {
      tokens.push(raw[i] + unit)
      i++
    } else {
      tokens.push(raw[i])
    }
  }
  if (tokens.at(-1) === 'GO') tokens.pop()
  return tokens
}

export type ParseResult =
  | { ok: true; command: CommandSpec; symbol: string | null; args: Args }
  | { ok: false; error: string }

// Each token fills the first argument that accepts it and is still empty.
function assignArgs(command: CommandSpec, tokens: string[]): { args: Args; rejected?: string } {
  const args: Args = {}
  for (const token of tokens) {
    const spec = command.args.find((a) => !(a.name in args) && a.parse(token) !== undefined)
    if (!spec) return { args, rejected: token }
    args[spec.name] = spec.parse(token)!
  }
  return { args }
}

function parseArgs(command: CommandSpec, tokens: string[]): Args | string {
  const { args, rejected } = assignArgs(command, tokens)
  if (rejected !== undefined) return `${command.codes[0]} does not understand "${rejected}"`
  const missing = command.args.find((a) => a.required && !(a.name in args))
  return missing ? `${command.codes[0]} needs a ${missing.name}` : args
}

// Grammar:
//   CODE args...        a command; symbol commands use the focused symbol
//   SYM CODE args...    a symbol, then a command (C C 1Y charts Citigroup)
//   SYM                 focus the symbol
//   $SYM                a $ forces a symbol when the ticker is also a code ($C is Citigroup)
export function parse(input: string): ParseResult {
  const tokens = tokenize(input)
  if (!tokens.length) return { ok: false, error: 'Type a command, or HELP for a list' }
  const [first, second] = tokens

  let symbol: string | null = null
  let command: CommandSpec | undefined
  let rest: string[]

  if (BY_CODE.has(first) && !BY_CODE.get(second)?.takesSymbol) {
    command = BY_CODE.get(first)!
    rest = tokens.slice(1)
  } else {
    symbol = first.replace(/^\$/, '')
    command = tokens.length > 1 ? BY_CODE.get(second) : FOCUS
    if (!command) return { ok: false, error: `Unknown command "${second}"` }
    rest = tokens.slice(2)
  }

  if (symbol !== null && !SYMBOL.test(symbol)) {
    return { ok: false, error: `"${symbol}" is not a valid symbol` }
  }
  if (symbol !== null && !command.takesSymbol) {
    return { ok: false, error: `${command.codes[0]} does not take a symbol` }
  }

  const args = parseArgs(command, rest)
  return typeof args === 'string' ? { ok: false, error: args } : { ok: true, command, symbol, args }
}

// The rules above, as the help sheet shows them. Every example must parse.
export const GRAMMAR: { rule: string; example: string }[] = [
  { rule: 'A symbol on its own focuses it', example: 'AAPL' },
  { rule: 'Symbol first, then the command code', example: 'AAPL C 6M' },
  { rule: 'Without a symbol, a command uses the focused one', example: 'C 1Y' },
  { rule: 'A $ marks a symbol that is also a code', example: '$C C 1Y' },
  { rule: 'Full words work too', example: 'AAPL chart 6 months' },
  { rule: 'Upper or lower case', example: 'aapl c line' },
  { rule: 'A trailing GO is ignored', example: 'AAPL C 6M GO' }
]

// Rows kept in command_history; also how many the command bar loads.
export const HISTORY_LIMIT = 300

export function recentSymbols(history: string[]): string[] {
  const symbols = new Set<string>()
  for (const text of history) {
    const result = parse(text)
    if (result.ok && result.symbol) symbols.add(result.symbol)
  }
  return [...symbols]
}

export interface Suggestion {
  kind: 'symbol' | 'command' | 'value'
  token: string
  detail: string
  // 'symbol', 'command', or the name of the argument the value is for.
  tag: string
  // Leading characters of token that the typed word matched, for highlighting.
  matched: number
  // The whole input once the suggestion is accepted.
  text: string
}

const MAX_SUGGESTIONS = 12
const MAX_SYMBOLS = 6

// Suggestions for the word being typed at the end of the input, given what comes before it.
export function complete(input: string, recentSymbols: string[]): Suggestion[] {
  const start = input.search(/\S*$/)
  const head = input.slice(0, start)
  const word = input.slice(start).toUpperCase()
  const before = tokenize(head)

  const suggest = (
    kind: Suggestion['kind'],
    token: string,
    detail: string,
    tag: string
  ): Suggestion => ({
    kind,
    token,
    detail,
    tag,
    matched: token.startsWith(word) ? word.length : 0,
    text: `${head}${token} `
  })

  const codes = (filter: (c: CommandSpec) => boolean): Suggestion[] =>
    word.startsWith('$')
      ? []
      : COMMANDS.filter((c) => filter(c) && !c.codes.includes(word)).flatMap((c) => {
          const code = c.codes.find((k) => k.startsWith(word))
          return code ? [suggest('command', code, c.summary, 'command')] : []
        })

  const values = (command: CommandSpec, tokens: string[]): Suggestion[] => {
    const { args, rejected } = assignArgs(command, tokens)
    if (rejected !== undefined) return []
    return command.args
      .filter((a) => !(a.name in args))
      .flatMap((a) =>
        a.values
          .filter(
            (v) =>
              a.parse(word) !== a.parse(v.token) &&
              [v.token, ...(v.aliases ?? [])].some((t) => t.startsWith(word))
          )
          .map((v) => suggest('value', v.token, v.about, a.name))
      )
  }

  let suggestions: Suggestion[]
  const [first, second] = before
  if (!first) {
    if (!word) return []
    const bare = word.replace(/^\$/, '')
    const symbols = recentSymbols
      .filter((s) => s.startsWith(bare))
      .map((s) => (word.startsWith('$') || BY_CODE.has(s) ? `$${s}` : s))
      .filter((token) => token !== word)
      .slice(0, MAX_SYMBOLS)
      .map((token) => suggest('symbol', token, 'Used recently', 'symbol'))
    suggestions = [...symbols, ...codes(() => true)]
  } else if (BY_CODE.has(first) && !BY_CODE.get(second)?.takesSymbol) {
    suggestions = values(BY_CODE.get(first)!, before.slice(1))
  } else if (!SYMBOL.test(first.replace(/^\$/, ''))) {
    suggestions = []
  } else if (!second) {
    suggestions = codes((c) => c.takesSymbol)
  } else {
    const command = BY_CODE.get(second)
    suggestions = command?.takesSymbol ? values(command, before.slice(2)) : []
  }
  return suggestions.slice(0, MAX_SUGGESTIONS)
}
