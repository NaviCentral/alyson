import type { NewAlertRule } from './alerts'
import {
  describeCall,
  parseCall,
  splitSteps,
  type Call,
  type CommandContext,
  type Outcome,
  type PanelTarget
} from './commands'
import { expandMacro, type LibraryItem, type NewLibraryItem } from './library'
import { reduce } from './reducer'
import type { Action, AppState, WindowId, WindowState } from './state'

// Running what was typed in the command bar. Each command runs against the state the ones before
// it left, so `TSLA; ALERT > 300` alerts on TSLA. Nothing leaves this function until every
// command has run, so an input that fails part way changes nothing.

export interface RunEnv {
  window: WindowId
  state: AppState
  // Commands run before, newest first.
  history: readonly string[]
  library: readonly LibraryItem[]
  // The chart commands go to in a state; the window's own focus decides it.
  chartTarget(state: AppState, window: WindowState): PanelTarget | null
}

export interface RunResult {
  actions: Action[]
  ui: Outcome['ui'] | null
  alerts: NewAlertRule[]
  saves: NewLibraryItem[]
  // What each command did, for the command bar's status.
  done: string[]
}

class Run {
  readonly result: RunResult = { actions: [], ui: null, alerts: [], saves: [], done: [] }

  constructor(
    private readonly env: RunEnv,
    private state: AppState
  ) {}

  private get win(): WindowState | undefined {
    return this.state.windows[this.env.window]
  }

  private act(actions: Action[]): void {
    for (const action of actions) {
      this.result.actions.push(action)
      this.state = reduce(this.state, action)
    }
  }

  private focus(symbol: string | null): void {
    if (symbol) this.act([{ type: 'focusSymbol', window: this.env.window, symbol }])
  }

  // A string is why the call cannot run.
  call(call: Call, inMacro: string | null): string | null {
    const win = this.win
    if (!win) return 'This window has closed'
    if (call.kind === 'command') {
      const ctx: CommandContext = {
        window: this.env.window,
        state: win,
        chart: this.env.chartTarget(this.state, win),
        app: this.state,
        history: this.env.history,
        library: this.env.library
      }
      this.result.done.push(describeCall(call, win.focusedSymbol))
      const outcome = call.command.run(call.symbol, call.args, ctx)
      if (outcome.error) return outcome.error
      this.act(outcome.actions)
      if (outcome.ui) this.result.ui = outcome.ui
      if (outcome.alert) this.result.alerts.push(outcome.alert)
      if (outcome.save) this.result.saves.push(outcome.save)
      return null
    }

    const { item } = call
    if (inMacro) return `${inMacro} cannot run ${item.name}; a macro runs commands only`
    this.result.done.push(describeCall(call, win.focusedSymbol))
    switch (item.kind) {
      case 'macro': {
        const steps = expandMacro(item, call.symbol, call.args, win.focusedSymbol)
        if (typeof steps === 'string') return steps
        for (const step of steps) {
          const inner = parseCall(step, this.env.library)
          if (!inner.ok) return `${item.name}: "${step}": ${inner.error}`
          const problem = this.call(inner, item.name)
          if (problem) return `${item.name}: ${problem}`
        }
        return null
      }
      case 'chart': {
        this.focus(call.symbol)
        this.act([{ type: 'showPanel', window: this.env.window, panel: 'chart' }])
        const target = this.win && this.env.chartTarget(this.state, this.win)
        if (!target) return `There is no chart to show as ${item.name}`
        this.act([
          {
            type: 'updateChart',
            key: target.key,
            panelId: target.panelId,
            chart: { ...item.chart, symbol: null }
          }
        ])
        return null
      }
      case 'layout': {
        this.focus(call.symbol)
        this.act([
          { type: 'showModule', window: this.env.window, module: item.module },
          {
            type: 'setLayout',
            key: `${item.module}:${win.view === 'split' ? 'split' : 'full'}`,
            layout: item.layout
          }
        ])
        return null
      }
    }
  }
}

export function runInput(input: string, env: RunEnv): RunResult | { error: string } {
  const steps = splitSteps(input)
  if (!steps.length) return { error: 'Type a command, or HELP for a list' }
  const run = new Run(env, env.state)
  for (const step of steps) {
    const call = parseCall(step, env.library)
    const where = steps.length > 1 ? `"${step}": ` : ''
    if (!call.ok) return { error: where + call.error }
    const problem = run.call(call, null)
    if (problem) return { error: where + problem }
  }
  return run.result
}

// What the input will do, for the hint as it is typed, or why part of it does not parse.
export function describeInput(
  input: string,
  library: readonly LibraryItem[],
  focused: string | null
): { text: string } | { error: string } {
  const steps = splitSteps(input)
  const described: string[] = []
  for (const step of steps) {
    const call = parseCall(step, library)
    if (!call.ok) return { error: steps.length > 1 ? `"${step}": ${call.error}` : call.error }
    described.push(describeCall(call, focused))
  }
  return { text: described.join(' ; ') }
}
