import { RANGES, type ChartStyle, type Range } from './chart'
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
}

type Value = string | number | boolean
type Args = Record<string, Value>

interface ArgSpec {
  name: string
  required?: boolean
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

const oneOf =
  <T extends string>(map: Record<string, T>) =>
  (token: string): T | undefined =>
    map[token]

const THEMES = oneOf<ThemeChoice>({
  DARK: 'dark',
  LIGHT: 'light',
  COLORBLIND: 'colorblind',
  CB: 'colorblind',
  'HIGH-CONTRAST': 'high-contrast',
  HIGHCONTRAST: 'high-contrast',
  HC: 'high-contrast',
  SYSTEM: 'system',
  AUTO: 'system'
})

const MODULE_NAMES = oneOf<ModuleId>({ TRADE: 'trade', STUDY: 'study' })

const TEXT_STEPS: Record<string, TextSize | '+' | '-'> = {
  '+': '+',
  '-': '-',
  ...Object.fromEntries(TEXT_SIZES.map((s) => [s.toUpperCase(), s]))
}

const range: ArgSpec = {
  name: 'range',
  parse: (t) => ((RANGES as readonly string[]).includes(t) ? t : undefined)
}

const style: ArgSpec = {
  name: 'style',
  parse: oneOf<ChartStyle>({ CANDLE: 'candle', CANDLES: 'candle', LINE: 'line' })
}

const module = (required = false): ArgSpec => ({ name: 'module', required, parse: MODULE_NAMES })

const focus = (symbol: string | null, ctx: CommandContext): Action[] =>
  symbol ? [{ type: 'focusSymbol', window: ctx.window, symbol }] : []

const showModule = (m: ModuleId, ctx: CommandContext): Action[] => [
  { type: 'showModule', window: ctx.window, module: m },
  { type: 'setView', window: ctx.window, view: 'single' }
]

export const FOCUS: CommandSpec = {
  id: 'focus',
  codes: [],
  takesSymbol: true,
  summary: 'Focus a symbol',
  args: [],
  describe: (symbol) => `Focus ${symbol}`,
  run: (symbol, _, ctx) => ({ actions: focus(symbol, ctx) })
}

export const COMMANDS: CommandSpec[] = [
  {
    id: 'chart',
    codes: ['C', 'CHART', 'GP'],
    takesSymbol: true,
    summary: 'Chart',
    args: [range, style],
    describe: (symbol, args) =>
      ['Chart', symbol, args.range && describeRange(String(args.range)), args.style]
        .filter(Boolean)
        .join(' · '),
    run: (symbol, args, ctx) => {
      const actions = focus(symbol, ctx)
      const chart: { range?: Range; style?: ChartStyle } = {}
      if (args.range) chart.range = args.range as Range
      if (args.style) chart.style = args.style as ChartStyle
      if (ctx.chart && Object.keys(chart).length) {
        actions.push({ type: 'updateChart', key: ctx.chart.key, panelId: ctx.chart.panelId, chart })
      }
      return { actions }
    }
  },
  {
    id: 'trade',
    codes: ['TRADE'],
    takesSymbol: false,
    summary: 'Show the Trade module',
    args: [],
    describe: () => 'Show Trade',
    run: (_, __, ctx) => ({ actions: showModule('trade', ctx) })
  },
  {
    id: 'study',
    codes: ['STUDY'],
    takesSymbol: false,
    summary: 'Show the Study module',
    args: [],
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
        name: 'view',
        required: true,
        parse: oneOf({ TRADE: 'trade', STUDY: 'study', SPLIT: 'split', BOTH: 'split' })
      }
    ],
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
    args: [{ name: 'theme', required: true, parse: THEMES }],
    describe: (_, args) => `Theme ${args.theme}`,
    run: (_, args) => ({ actions: [{ type: 'setTheme', theme: args.theme as ThemeChoice }] })
  },
  {
    id: 'text',
    codes: ['TEXT'],
    takesSymbol: false,
    summary: 'Change the text size',
    args: [{ name: 'size', required: true, parse: (t) => TEXT_STEPS[t] }],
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
    describe: () => 'Open settings',
    run: () => ({ actions: [], ui: 'settings' })
  },
  {
    id: 'help',
    codes: ['HELP', '?'],
    takesSymbol: false,
    summary: 'List commands',
    args: [],
    describe: () => 'List commands',
    run: () => ({ actions: [], ui: 'help' })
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

function parseArgs(command: CommandSpec, tokens: string[]): Args | string {
  const args: Args = {}
  for (const token of tokens) {
    const spec = command.args.find((a) => !(a.name in args) && a.parse(token) !== undefined)
    if (!spec) return `${command.codes[0]} does not understand "${token}"`
    args[spec.name] = spec.parse(token)!
  }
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
