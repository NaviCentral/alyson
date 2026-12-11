import type { CheckName, CheckResult } from './checks'
import type { MarketApi } from './market'
import type { Action, AppState, WindowId } from './state'

export type UiRequest = 'settings' | 'help'

export interface AlysonApi {
  runCheck(name: CheckName): Promise<CheckResult>
  connect(): Promise<{ windowId: WindowId; state: AppState }>
  onState(listener: (state: AppState) => void): () => void
  dispatch(action: Action): void
  // Requests for window-local UI from the main process (capture mode, menus).
  onUi(listener: (request: UiRequest) => void): () => void
  market: MarketApi
}
