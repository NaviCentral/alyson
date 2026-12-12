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
      model: string
      ms: number
    }
  | { ok: false; error: string }

export interface ClaudeApi {
  // For the window that asks: its focused symbol and module go with the text.
  translate(text: string): Promise<TranslateResult>
}
