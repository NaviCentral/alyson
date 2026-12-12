import type { DatabaseSync } from 'node:sqlite'
import type { LibraryItem } from '../shared/library'
import {
  ANSWER_SCHEMA,
  checkAnswer,
  TRANSLATE_MODEL,
  translateSystemPrompt,
  translateUserPrompt,
  type TranslateRequest,
  type TranslateResult
} from '../shared/translate'
import { agentBase } from './claude'
import { listLibrary } from './libraryStore'

// A translation normally takes a second or two; past this the query is stopped rather than left
// holding a Claude Code process.
const TIMEOUT_MS = 30_000

// The Eastern date, which is the trading day the owner means by "today".
const today = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date())

export async function translateText(
  request: TranslateRequest,
  library: readonly LibraryItem[],
  dataDir: string
): Promise<TranslateResult> {
  const { query } = await import('@anthropic-ai/claude-agent-sdk')
  // ALYSON_TRANSLATE_MODEL is for trying another model against the phrase test.
  const model = process.env.ALYSON_TRANSLATE_MODEL || TRANSLATE_MODEL
  const start = performance.now()
  const abortController = new AbortController()
  const timer = setTimeout(() => abortController.abort(), TIMEOUT_MS)
  try {
    for await (const message of query({
      prompt: translateUserPrompt(request, today()),
      options: {
        ...agentBase(dataDir),
        abortController,
        model,
        effort: 'low',
        systemPrompt: translateSystemPrompt(library),
        tools: [],
        maxTurns: 1,
        persistSession: false,
        outputFormat: { type: 'json_schema', schema: ANSWER_SCHEMA }
      }
    })) {
      if (message.type !== 'result') continue
      if (message.subtype !== 'success' || message.is_error) {
        const detail = message.subtype === 'success' ? message.result : message.subtype
        return { ok: false, error: `Claude could not answer: ${detail}` }
      }
      const checked = checkAnswer(message.structured_output, library)
      const ms = Math.round(performance.now() - start)
      return checked.ok ? { ...checked, model, ms } : checked
    }
    return { ok: false, error: 'Claude ended without an answer' }
  } catch (error) {
    if (abortController.signal.aborted) return { ok: false, error: 'Claude took too long' }
    const detail = error instanceof Error ? error.message : String(error)
    return { ok: false, error: `Claude could not be reached: ${detail}` }
  } finally {
    clearTimeout(timer)
  }
}

// Free-form text to commands with the faster model.
export function translate(
  db: () => DatabaseSync,
  dataDir: string,
  request: TranslateRequest
): Promise<TranslateResult> {
  return translateText(request, listLibrary(db()), dataDir)
}
