import { describeRule, type AlertRule, type NewAlertRule } from './alerts'
import { RANGES, chartChange, type ChartStyle, type Range, type SessionLine } from './chart'
import { panelsOf } from './fit'
import {
  checkItemShape,
  findItem,
  KIND_NAMES,
  MAX_STEPS,
  NAME_PATTERN,
  type LibraryItem,
  type MacroParam,
  type NewLibraryItem
} from './library'
import {
  TEXT_SIZES,
  visibleLayoutKey,
  type Action,
  type AppState,
  type LayoutKey,
  type ModuleId,
  type TextSize,
  type ThemeChoice,
  type WindowId,
  type WindowState
} from './state'

export interface PanelTarget {
  key: LayoutKey
  panelId: string
}

export interface CommandContext {
  window: WindowId
  state: WindowState
  // The chart panel the command applies to, if the focused module has one.
  chart: PanelTarget | null
  // The whole app state, for commands that save what a window shows.
  app: AppState
  // Commands run before, newest first, as typed.
  history: readonly string[]
  library: readonly LibraryItem[]
}

export interface Outcome {
  actions: Action[]
  ui?: 'settings' | 'help'
  // Saved by the main process, outside the app state.
  alert?: NewAlertRule
  save?: NewLibraryItem
  // Why the command could not run; nothing in the input runs.
  error?: string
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

// Study's panels come to the front without leaving side-by-side view.
const showStudyPanel = (
  panel: 'library' | 'builder' | 'research',
  ctx: CommandContext
): Action[] => [
  { type: 'showModule', window: ctx.window, module: 'study' },
  { type: 'showPanel', window: ctx.window, panel }
]

// A Library name: built-in codes are not free.
const itemName: ArgSpec = {
  name: 'name',
  required: true,
  values: [],
  parse: (t) => (NAME_PATTERN.test(t) && !BY_CODE.has(t) ? t : undefined)
}

const stepCount: ArgSpec = {
  name: 'count',
  values: [],
  parse: (t) =>
    /^\d{1,2}$/.test(t) && Number(t) >= 1 && Number(t) <= MAX_STEPS ? Number(t) : undefined
}

const templateKind = oneOf<'chart' | 'layout'>(
  'what',
  { CHART: 'chart', LAYOUT: 'layout' },
  { chart: 'the chart commands go to (the default)', layout: 'the panels of this module' }
)

const refuse = (error: string): Outcome => ({ actions: [], error })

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
    summary: 'Alert when the price reaches a level (once, unless REPEAT)',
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
  },
  {
    id: 'macro',
    codes: ['MACRO'],
    takesSymbol: false,
    summary: 'Save the last commands as a macro, run by typing its name',
    args: [itemName, stepCount],
    example: 'MACRO MORNING 2',
    describe: (_, args) => {
      const n = Number(args.count ?? 1)
      return `Save the last ${n === 1 ? 'command' : `${n} commands`} as ${args.name ?? 'a macro'}`
    },
    run: (_, args, ctx) => {
      const name = String(args.name)
      const problem = libraryNameProblem(name, ctx.library)
      if (problem) return refuse(problem)
      const macro = macroFromHistory(name, ctx.history, Number(args.count ?? 1), ctx.library)
      return typeof macro === 'string' ? refuse(macro) : { actions: [], save: macro }
    }
  },
  {
    id: 'template',
    codes: ['TEMPLATE', 'TPL'],
    takesSymbol: false,
    summary: 'Save the chart, or this module’s panels, as a template',
    args: [itemName, templateKind],
    example: 'TEMPLATE OPEN5',
    describe: (_, args) =>
      `Save ${args.what === 'layout' ? 'these panels' : 'the chart'} as ${args.name ?? 'a template'}`,
    run: (_, args, ctx) => {
      const name = String(args.name)
      const problem = libraryNameProblem(name, ctx.library)
      if (problem) return refuse(problem)
      if (args.what === 'layout') {
        const layout = ctx.app.layouts[visibleLayoutKey(ctx.state)]
        if (!layout) return refuse('There are no panels to save')
        const item = checkItemShape({
          kind: 'layout',
          name,
          module: ctx.state.activeModule,
          layout
        })
        return typeof item === 'string' ? refuse(item) : { actions: [], save: item }
      }
      const layout = ctx.chart && ctx.app.layouts[ctx.chart.key]
      const chart = layout && panelsOf(layout).find((p) => p.id === ctx.chart!.panelId)?.chart
      if (!chart) return refuse('There is no chart to save')
      const item = checkItemShape({ kind: 'chart', name, chart })
      return typeof item === 'string' ? refuse(item) : { actions: [], save: item }
    }
  },
  {
    id: 'library',
    codes: ['LIB', 'LIBRARY'],
    takesSymbol: false,
    summary: 'Show the Library of macros and templates',
    args: [],
    example: 'LIB',
    describe: () => 'Show the Library',
    run: (_, __, ctx) => ({ actions: showStudyPanel('library', ctx) })
  },
  {
    id: 'builder',
    codes: ['BUILD', 'BUILDER'],
    takesSymbol: false,
    summary: 'Show the chart builder',
    args: [],
    example: 'BUILD',
    describe: () => 'Show the chart builder',
    run: (_, __, ctx) => ({ actions: showStudyPanel('builder', ctx) })
  },
  {
    id: 'research',
    codes: ['RESEARCH', 'RES'],
    takesSymbol: false,
    summary: 'Show the research conversation with Claude',
    args: [],
    example: 'RESEARCH',
    describe: () => 'Show research',
    run: (_, __, ctx) => ({ actions: showStudyPanel('research', ctx) })
  }
]

// Commands that save to the Library, which a macro cannot contain.
const SAVES = new Set(['macro', 'template'])

// Why `name` cannot be given to a new Library item, or null if it can. `ownId` is the item being
// renamed, which may keep its name.
export function libraryNameProblem(
  name: string,
  library: readonly LibraryItem[],
  ownId?: string
): string | null {
  if (!NAME_PATTERN.test(name)) {
    return 'A name is 2 to 16 letters, digits or underscores, starting with a letter'
  }
  if (BY_CODE.has(name)) return `${name} is a built-in command`
  const taken = findItem(library, name)
  return taken && taken.id !== ownId
    ? `${name} is already in the Library; rename or delete it there first`
    : null
}

// One input may hold several commands separated by semicolons.
export const splitSteps = (input: string): string[] =>
  input
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)

// The last `count` commands run, oldest first, as a macro (see macroFromCommands).
export function macroFromHistory(
  name: string,
  history: readonly string[],
  count: number,
  library: readonly LibraryItem[]
): NewLibraryItem | string {
  // MACRO itself is the newest entry once it has run, so it is never among them.
  const entries = history.filter((text) => tokenize(text)[0] !== 'MACRO').slice(0, count)
  if (entries.length < count) {
    return entries.length
      ? `Only ${entries.length} command${entries.length === 1 ? '' : 's'} to save`
      : 'No commands to save yet'
  }
  return macroFromCommands(name, entries.reverse(), library)
}

// Commands as typed, oldest first, as a macro. When they name exactly one symbol, it becomes the
// macro's symbol parameter, so the macro can be run for any symbol. A string is why they cannot
// be saved.
export function macroFromCommands(
  name: string,
  commands: readonly string[],
  library: readonly LibraryItem[]
): NewLibraryItem | string {
  const steps = commands.flatMap(splitSteps)
  if (!steps.length) return 'No commands to save yet'
  if (steps.length > MAX_STEPS) return `A macro has at most ${MAX_STEPS} steps`
  const symbols = new Set<string>()
  const parsed: { tokens: string[]; named: boolean }[] = []
  for (const step of steps) {
    const call = parseCall(step, library)
    if (!call.ok) return `"${step}" no longer runs: ${call.error}`
    if (call.kind === 'item') return `A macro cannot run ${call.item.name}, which is in the Library`
    if (SAVES.has(call.command.id)) return 'A macro cannot save to the Library'
    if (call.symbol) symbols.add(call.symbol)
    parsed.push({ tokens: tokenize(step), named: call.symbol !== null })
  }
  const params: MacroParam[] = symbols.size === 1 ? [{ name: 'symbol', kind: 'symbol' }] : []
  return {
    kind: 'macro',
    name,
    description: '',
    params,
    // A step that names a symbol starts with it.
    steps: parsed.map(({ tokens, named }) =>
      (params.length && named ? ['$1', ...tokens.slice(1)] : tokens).join(' ')
    )
  }
}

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

// A built-in command, or a Library item by name with what follows it.
export type Call =
  | { kind: 'command'; command: CommandSpec; symbol: string | null; args: Args }
  | { kind: 'item'; item: LibraryItem; symbol: string | null; args: string[] }

export type CallResult = ({ ok: true } & Call) | { ok: false; error: string }

function itemCall(item: LibraryItem, symbol: string | null, args: string[]): CallResult {
  if (item.kind === 'macro') return { ok: true, kind: 'item', item, symbol, args }
  // A template takes a symbol before or after its name.
  if (symbol === null && args.length) [symbol, args] = [args[0].replace(/^\$/, ''), args.slice(1)]
  if (args.length) return { ok: false, error: `${item.name} does not understand "${args[0]}"` }
  if (symbol !== null && !SYMBOL.test(symbol)) {
    return { ok: false, error: `"${symbol}" is not a valid symbol` }
  }
  return { ok: true, kind: 'item', item, symbol, args }
}

// As parse, with Library names: NAME args... or SYM NAME args... Built-in codes win over names,
// and names over symbols; a $ marks a symbol that is also a name.
export function parseCall(input: string, library: readonly LibraryItem[]): CallResult {
  const tokens = tokenize(input)
  const [first, second] = tokens
  if (first && !BY_CODE.has(first)) {
    const item = findItem(library, first)
    if (item) return itemCall(item, null, tokens.slice(1))
    const named = findItem(library, second)
    const symbol = first.replace(/^\$/, '')
    if (named && SYMBOL.test(symbol)) return itemCall(named, symbol, tokens.slice(2))
  }
  const result = parse(input)
  return result.ok ? { ...result, kind: 'command' } : result
}

// What a call will do, for the command bar's hint. A command without a symbol acts on the
// focused one, so the hint names it.
export function describeCall(call: Call, focused: string | null): string {
  if (call.kind === 'command') {
    return call.command.describe(
      call.symbol ?? (call.command.takesSymbol ? focused : null),
      call.args
    )
  }
  const { item } = call
  const symbol = call.symbol ?? (item.kind === 'macro' && !item.params.length ? null : focused)
  const target = [symbol, ...call.args].filter(Boolean).join(' ')
  switch (item.kind) {
    case 'macro': {
      const n = item.steps.length
      return [`Run ${item.name}`, target, `${n} step${n === 1 ? '' : 's'}`]
        .filter(Boolean)
        .join(' · ')
    }
    case 'chart':
      return [`Chart as ${item.name}`, symbol].filter(Boolean).join(' · ')
    case 'layout':
      return [`Arrange ${item.module} as ${item.name}`, symbol].filter(Boolean).join(' · ')
  }
}

// Why a macro's steps cannot be saved, or null. Steps are checked with every symbol parameter
// filled in; a step with a value parameter is checked when it runs, since the value is unknown.
export function macroStepsProblem(
  steps: readonly string[],
  params: readonly MacroParam[],
  library: readonly LibraryItem[]
): string | null {
  for (const step of steps) {
    const placeholders = [...step.matchAll(/\$([1-9])/g)].map((m) => Number(m[1]) - 1)
    if (placeholders.some((i) => i >= params.length)) {
      return `"${step}" uses a parameter the macro does not have`
    }
    if (placeholders.some((i) => params[i].kind === 'value')) continue
    const call = parseCall(step.replace(/\$[1-9]/g, '$SPY'), library)
    if (!call.ok) return `"${step}": ${call.error}`
    if (call.kind === 'item') return `A macro cannot run ${call.item.name}, which is in the Library`
    if (SAVES.has(call.command.id)) return 'A macro cannot save to the Library'
  }
  return null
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

// The grammar, every command and the Library as plain text, for Claude: the command bar's
// translator and the research conversation's proposals both write commands from it. Built from
// the registry, so it never drifts from what the parser accepts.
export function commandReference(library: readonly LibraryItem[]): string {
  const lines = ['Grammar:', ...GRAMMAR.map((g) => `- ${g.rule}: ${g.example}`)]
  lines.push('- Separate several commands with semicolons: SPY C 5D OVER; SPY OC', '', 'Commands:')
  for (const c of [FOCUS, ...COMMANDS]) {
    const codes = c.codes.length ? c.codes.join(', ') : '(no code: the symbol alone)'
    const args = c.args.map((a) => {
      const values = a.values.map(
        (v) => [v.token, ...(v.aliases ?? [])].join('/') + (v.about ? ` (${v.about})` : '')
      )
      return `${a.name}${a.required ? '' : '?'}: ${values.length ? values.join(', ') : 'any'}`
    })
    lines.push(
      `- ${codes}${c.takesSymbol ? ' [takes a symbol]' : ''}: ${c.summary}. Example: ${c.example}` +
        (args.length ? `\n  Arguments, in any order: ${args.join('; ')}` : '')
    )
  }
  lines.push('', 'Library (run by name, like a command):')
  if (!library.length) lines.push('- (empty)')
  for (const item of library) {
    const detail =
      item.kind === 'macro'
        ? `macro, parameters: ${item.params.map((p, i) => `$${i + 1} ${p.name} (${p.kind})`).join(', ') || 'none'}; steps: ${item.steps.join('; ')}`
        : item.kind === 'chart'
          ? `chart template, ${item.chart.range} ${item.chart.style}${item.chart.grouping === 'session' ? ' overlaid' : ''}`
          : `layout template for ${item.module}`
    lines.push(`- ${item.name}: ${[item.description, detail].filter(Boolean).join('. ')}`)
  }
  return lines.join('\n')
}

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
export function complete(
  input: string,
  recentSymbols: string[],
  library: readonly LibraryItem[] = []
): Suggestion[] {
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

  const items = (): Suggestion[] =>
    word.startsWith('$')
      ? []
      : library
          .filter((i) => i.name !== word && i.name.startsWith(word))
          .map((i) =>
            suggest(
              'command',
              i.name,
              i.description || KIND_NAMES[i.kind],
              i.kind === 'macro' ? 'macro' : 'template'
            )
          )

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
    suggestions = [...symbols, ...codes(() => true), ...items()]
  } else if (BY_CODE.has(first) && !BY_CODE.get(second)?.takesSymbol) {
    suggestions = values(BY_CODE.get(first)!, before.slice(1))
  } else if (findItem(library, first) || !SYMBOL.test(first.replace(/^\$/, ''))) {
    suggestions = []
  } else if (!second) {
    suggestions = [...codes((c) => c.takesSymbol), ...items()]
  } else {
    const command = BY_CODE.get(second)
    suggestions = command?.takesSymbol ? values(command, before.slice(2)) : []
  }
  return suggestions.slice(0, MAX_SUGGESTIONS)
}
