import type { CheckName, CheckResult } from './checks'
import type { Action, AppState, WindowId } from './state'

export interface AlysonApi {
  runCheck(name: CheckName): Promise<CheckResult>
  connect(): Promise<{ windowId: WindowId; state: AppState }>
  onState(listener: (state: AppState) => void): () => void
  dispatch(action: Action): void
}
