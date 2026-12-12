import type { DatabaseSync } from 'node:sqlite'
import type { TranslateRequest, TranslateResult } from '../shared/translate'

// Free-form text to commands with the faster model (stream L).
export async function translate(
  db: () => DatabaseSync,
  dataDir: string,
  request: TranslateRequest
): Promise<TranslateResult> {
  void db
  void dataDir
  void request
  return { ok: false, error: 'Plain-language commands are not built yet' }
}
