import { RANGES, type ChartSpec, type DerivedLine, type Range, type SessionLine } from './chart'
import { PANEL_TYPES, type LayoutNode } from './layout'
import type { ModuleId } from './state'

// The Library: macros and templates saved by name and run by typing the name in the command bar
// (docs/PLAN.md, Core design). Names share one namespace, and built-in codes win over them.

// A macro's parameter, written $1 to $9 in its steps in the order listed. A symbol parameter
// left out takes the window's focused symbol when the macro runs.
export interface MacroParam {
  name: string
  kind: 'symbol' | 'value'
}

interface ItemBase {
  id: string
  // Upper case, as typed in the command bar.
  name: string
  description: string
  createdAt: number
  updatedAt: number
}

// A saved command sequence. It replays through the parser with no call to Claude.
export interface Macro extends ItemBase {
  kind: 'macro'
  params: MacroParam[]
  // Command texts, run in order.
  steps: string[]
}

// A chart's settings with the symbol left open: applied to the chart commands go to, which then
// follows the window's focused symbol.
export interface ChartTemplate extends ItemBase {
  kind: 'chart'
  chart: Omit<ChartSpec, 'symbol'>
}

// A module's panel arrangement, with every chart in it following the focused symbol.
export interface LayoutTemplate extends ItemBase {
  kind: 'layout'
  module: ModuleId
  layout: LayoutNode
}

export type LibraryItem = Macro | ChartTemplate | LayoutTemplate
export type LibraryKind = LibraryItem['kind']

type New<T> = T extends unknown ? Omit<T, 'id' | 'createdAt' | 'updatedAt'> : never
export type NewLibraryItem = New<LibraryItem>

export interface LibraryApi {
  // Sorted by name.
  items(): Promise<LibraryItem[]>
  // null once saved, otherwise why not.
  add(item: NewLibraryItem): Promise<string | null>
  update(id: string, item: NewLibraryItem): Promise<string | null>
  remove(id: string): Promise<void>
  onItems(listener: (items: LibraryItem[]) => void): () => void
}

export const KIND_NAMES: Record<LibraryKind, string> = {
  macro: 'Macro',
  chart: 'Chart template',
  layout: 'Layout template'
}

export const NAME_PATTERN = /^[A-Z][A-Z0-9_]{1,15}$/
export const MAX_STEPS = 20
export const MAX_STEP_LENGTH = 200
export const MAX_PARAMS = 9
export const MAX_DESCRIPTION = 300

export const findItem = (
  library: readonly LibraryItem[],
  name: string | undefined
): LibraryItem | undefined => (name ? library.find((item) => item.name === name) : undefined)

// The macro's steps with its parameters filled in, in order, from a leading symbol and then
// `args`. A symbol parameter left out takes `focused`; a leading symbol for a macro without one
// is focused first, so its steps act on it. A string is why it cannot run.
export function expandMacro(
  macro: Macro,
  symbol: string | null,
  args: readonly string[],
  focused: string | null
): string[] | string {
  const given = [...args]
  const values: (string | null)[] = macro.params.map(() => null)
  const firstSymbol = macro.params.findIndex((p) => p.kind === 'symbol')
  const before: string[] = []
  if (symbol !== null) {
    if (firstSymbol < 0) before.push(`$${symbol}`)
    else values[firstSymbol] = symbol
  }
  for (let i = 0; i < values.length && given.length; i++) {
    if (values[i] === null) values[i] = given.shift()!
  }
  if (given.length) return `${macro.name} does not understand "${given[0]}"`
  for (let i = 0; i < values.length; i++) {
    if (values[i] === null && macro.params[i].kind === 'symbol') values[i] = focused
    if (values[i] === null) return `${macro.name} needs a ${macro.params[i].name}`
  }
  // A $ before a symbol keeps one that is also a command code, such as C, a symbol.
  const filled = values.map((v, i) => (macro.params[i].kind === 'symbol' ? `$${v}` : v!))
  return [
    ...before,
    ...macro.steps.map((step) =>
      step.replace(/\$([1-9])/g, (whole, digit: string) => filled[Number(digit) - 1] ?? whole)
    )
  ]
}

const isString = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max

// An item as a window or Claude sent it, with its shape checked; a string is why it was refused.
// Whether the name is free and the steps parse is checked by the caller, which knows the
// commands and the rest of the library.
export function checkItemShape(input: unknown): NewLibraryItem | string {
  if (typeof input !== 'object' || input === null) return 'Not a library item'
  const item = input as Record<string, unknown>
  const name = typeof item.name === 'string' ? item.name.trim().toUpperCase() : ''
  if (!NAME_PATTERN.test(name)) {
    return 'A name is 2 to 16 letters, digits or underscores, starting with a letter'
  }
  const description = item.description ?? ''
  if (!isString(description, MAX_DESCRIPTION)) return 'The description is too long'
  switch (item.kind) {
    case 'macro': {
      const { steps, params } = item
      if (!Array.isArray(steps) || !steps.length || steps.length > MAX_STEPS) {
        return `A macro has 1 to ${MAX_STEPS} steps`
      }
      if (!steps.every((s) => isString(s, MAX_STEP_LENGTH) && s.trim())) {
        return 'Each step is one command'
      }
      if (!Array.isArray(params) || params.length > MAX_PARAMS) {
        return `A macro has at most ${MAX_PARAMS} parameters`
      }
      const goodParam = (p: unknown): p is MacroParam =>
        typeof p === 'object' &&
        p !== null &&
        isString((p as MacroParam).name, 40) &&
        ((p as MacroParam).kind === 'symbol' || (p as MacroParam).kind === 'value')
      if (!params.every(goodParam)) return 'Each parameter has a name and is a symbol or a value'
      return {
        kind: 'macro',
        name,
        description,
        params: params.map((p) => ({ name: p.name, kind: p.kind })),
        steps: steps.map((s) => s.trim())
      }
    }
    case 'chart': {
      const chart = openChart(item.chart)
      return chart ? { kind: 'chart', name, description, chart } : 'Not a chart the app can draw'
    }
    case 'layout': {
      const { module, layout } = item
      if (module !== 'trade' && module !== 'study') return 'A layout template names its module'
      if (!isLayout(layout)) return 'A layout template needs a layout the app can draw'
      return { kind: 'layout', name, description, module, layout: openSymbols(layout) }
    }
    default:
      return 'A library item is a macro, a chart template or a layout template'
  }
}

const MAX_LINES = 8
const LENGTHS = { min: 2, max: 400 }

function isDerived(line: unknown): line is DerivedLine {
  if (typeof line !== 'object' || line === null) return false
  const { kind, length, width } = line as Record<string, unknown>
  const okLength = Number.isInteger(length) && (length as number) >= LENGTHS.min
  switch (kind) {
    case 'sma':
    case 'ema':
      return okLength && (length as number) <= LENGTHS.max
    case 'band':
      return (
        okLength &&
        (length as number) <= LENGTHS.max &&
        typeof width === 'number' &&
        width > 0 &&
        width <= 5
      )
    case 'vwap':
    case 'median':
    case 'mean':
      return true
    default:
      return false
  }
}

// A chart's settings, checked, with the symbol taken out; null if the chart could not be drawn.
export function openChart(input: unknown): Omit<ChartSpec, 'symbol'> | null {
  if (typeof input !== 'object' || input === null) return null
  const { range, interval, grouping, style, derived, across } = input as Record<string, unknown>
  if (!(RANGES as readonly unknown[]).includes(range)) return null
  if (interval !== 'day' && interval !== 'minute') return null
  if (grouping !== 'none' && grouping !== 'session') return null
  if (style !== 'candle' && style !== 'line') return null
  if (!Array.isArray(derived) || derived.length > MAX_LINES || !derived.every(isDerived)) {
    return null
  }
  const lines =
    across === undefined
      ? undefined
      : Array.isArray(across) && across.every((a) => a === 'median' || a === 'mean')
        ? (across as SessionLine[])
        : null
  if (lines === null) return null
  return {
    range: range as Range,
    interval,
    grouping,
    style,
    derived: derived.map((d) => ({ ...d })),
    ...(lines && { across: [...lines] })
  }
}

const MAX_DEPTH = 8
const MAX_PANELS = 40

// Whether `node` is a layout the renderer can draw: every tab group has panels of known types
// and an active tab among them, and every split has children with sizes for each.
export function isLayout(node: unknown, depth = 0): node is LayoutNode {
  if (typeof node !== 'object' || node === null || depth > MAX_DEPTH) return false
  const n = node as Record<string, unknown>
  if (n.kind === 'tabs') {
    const { panels, active } = n
    return (
      Array.isArray(panels) &&
      panels.length > 0 &&
      panels.length <= MAX_PANELS &&
      Number.isInteger(active) &&
      (active as number) >= 0 &&
      (active as number) < panels.length &&
      panels.every(
        (p) =>
          typeof p === 'object' &&
          p !== null &&
          typeof p.id === 'string' &&
          (PANEL_TYPES as readonly string[]).includes(p.type) &&
          (p.chart === undefined || openChart(p.chart) !== null)
      )
    )
  }
  if (n.kind === 'split') {
    const { direction, children, sizes } = n
    return (
      (direction === 'row' || direction === 'column') &&
      Array.isArray(children) &&
      Array.isArray(sizes) &&
      children.length > 0 &&
      sizes.length === children.length &&
      sizes.every((s) => typeof s === 'number' && s > 0 && s <= 1) &&
      children.every((c) => isLayout(c, depth + 1))
    )
  }
  return false
}

// The layout with every chart following the focused symbol.
export function openSymbols(node: LayoutNode): LayoutNode {
  return node.kind === 'tabs'
    ? {
        ...node,
        panels: node.panels.map((p) =>
          p.chart ? { ...p, chart: { ...p.chart, symbol: null } } : p
        )
      }
    : { ...node, children: node.children.map(openSymbols) }
}
