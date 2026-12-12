import { ipcMain } from 'electron'
import type { TranslateResult } from '../shared/translate'
import { call } from './services'
import { getState } from './store'
import { windowIdFor } from './windows'

// Longer than anything typed into the command bar.
const MAX_TEXT = 500

export function startClaude(): void {
  ipcMain.handle(
    'claude:translate',
    (event, text: unknown): Promise<TranslateResult> | TranslateResult => {
      if (typeof text !== 'string' || !text.trim()) {
        return { ok: false, error: 'Nothing to translate' }
      }
      if (text.length > MAX_TEXT) {
        return {
          ok: false,
          error: `That is too long for the command bar (${MAX_TEXT} characters at most)`
        }
      }
      const id = windowIdFor(event.sender.id)
      const win = id ? getState().windows[id] : undefined
      return call('translate', {
        text: text.trim(),
        focusedSymbol: win?.focusedSymbol ?? null,
        module: win?.activeModule ?? 'trade'
      })
    }
  )
}
