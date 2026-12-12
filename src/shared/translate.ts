import { commandReference, parseCall, splitSteps } from './commands'
import type { LibraryItem } from './library'
import type { ModuleId } from './state'

// Free-form text in the command bar, translated into commands by Claude (docs/PLAN.md, Claude).
// The commands come back as one input for the bar, checked by the parser, and run only when the
// user presses Enter.

export interface TranslateRequest {
  text: string
  focusedSymbol: string | null
  module: ModuleId
}

export type TranslateResult =
  | {
      ok: true
      // Commands separated by semicolons, every one of which parses.
      commands: string
      // Commands Claude wrote that do not parse, left out of `commands`.
      skipped: string[]
      model: string
      ms: number
    }
  | { ok: false; error: string }

export interface ClaudeApi {
  // For the window that asks: its focused symbol and module go with the text.
  translate(text: string): Promise<TranslateResult>
}

// The owner chose Haiku 5.5 first, moving to Sonnet 5.5 only if it misreads too many phrases.
export const TRANSLATE_MODEL = 'claude-haiku-5-5'

// One flat object rather than a union: the schema becomes a tool's input, which must be an object.
export const ANSWER_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    commands: {
      type: 'array',
      items: { type: 'string' },
      description: 'The commands, one per entry, in the order they run'
    },
    cannot: {
      type: 'string',
      description: 'Why the app cannot do what was asked, in one short sentence'
    }
  },
  additionalProperties: false
}

// Two words or more, so a lone word, which the parser reads as a symbol, never reaches Claude.
export const looksLikeFreeText = (text: string): boolean =>
  /[a-z]/i.test(text) && text.trim().split(/\s+/).length >= 2

const RULES = `You are the command bar of Alyson, a desktop trading station for US stocks, ETFs and options. The user typed plain words instead of a command. Write the app commands that do what they asked. The commands are put back in the command bar for the user to check, and run only when they press Enter.

How to answer:
- Answer with "commands": one command per entry, in the order they should run. Use only the codes and argument values in the reference below, and write commands the way its examples are written, in upper case.
- Each command runs after the ones before it, and a command without a symbol acts on the focused symbol, which the commands before it may have changed: after TSLA OC, ALERT < 300 is an alert on TSLA. Naming the symbol in each command is always safe.
- Turn company and fund names into their US tickers: Tesla is TSLA, Apple is AAPL, Citigroup is C, the S&P 500 is SPY, the Nasdaq 100 is QQQ. Put $ before a ticker that is also a command code, such as $C.
- "This", "it", "this stock" or no symbol at all means the focused symbol: leave the symbol out.
- For a chart span the ranges do not offer, use the shortest range that covers it.
- When the text names an item in the Library, run that item by its name rather than writing out its steps.
- Write only what was asked. Do not add commands the user did not ask for.
- If the app has no command for something the text asks, answer with "cannot" instead, in one short sentence naming what the app cannot do, and no commands. That includes placing, changing or cancelling orders, news, questions about prices or companies, advice, and alerts on anything but a price level. Never guess a price or level the text does not give.`

// The system prompt: the same for every text until the Library changes.
export function translateSystemPrompt(library: readonly LibraryItem[]): string {
  return `${RULES}\n\nThe app's commands:\n\n${commandReference(library)}`
}

export function translateUserPrompt(request: TranslateRequest, today: string): string {
  return [
    `Focused symbol: ${request.focusedSymbol ?? 'none'}`,
    `Module in front: ${request.module === 'study' ? 'Study' : 'Trade'}`,
    `Today: ${today}`,
    '',
    `Text: ${request.text}`
  ].join('\n')
}

export type CheckedAnswer =
  { ok: true; commands: string; skipped: string[] } | { ok: false; error: string }

// Claude's answer as the command bar takes it: only commands the parser accepts.
export function checkAnswer(answer: unknown, library: readonly LibraryItem[]): CheckedAnswer {
  if (typeof answer !== 'object' || answer === null) {
    return { ok: false, error: 'Claude did not answer with commands' }
  }
  const { commands, cannot } = answer as Record<string, unknown>
  if (typeof cannot === 'string' && cannot.trim()) return { ok: false, error: cannot.trim() }
  const steps = Array.isArray(commands)
    ? commands.flatMap((c) => (typeof c === 'string' ? splitSteps(c) : []))
    : []
  if (!steps.length) return { ok: false, error: 'Claude found no commands for that' }
  const good = steps.filter((step) => parseCall(step, library).ok)
  const skipped = steps.filter((step) => !good.includes(step))
  if (!good.length) {
    const first = parseCall(skipped[0], library)
    const why = first.ok ? '' : `: ${first.error}`
    return { ok: false, error: `Claude wrote "${skipped[0]}", which does not parse${why}` }
  }
  return { ok: true, commands: good.join('; '), skipped }
}
