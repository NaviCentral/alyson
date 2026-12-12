import type { AlertsApi } from './alerts'
import type { BrokerApi } from './broker'
import type { CheckName, CheckResult } from './checks'
import type { LibraryApi } from './library'
import type { MarketApi } from './market'
import type { ResearchApi } from './research'
import type { Action, AppState, WindowId } from './state'
import type { ClaudeApi } from './translate'

export type UiRequest = 'settings' | 'help'

// Where the in-app title bar sits and its colours, so the OS window buttons drawn over it
// (Windows caption buttons, macOS traffic lights) line up and match the theme.
export interface TitleBarMetrics {
  centreY: number
  symbolColor: string
  backgroundColor: string
}

export interface AlysonApi {
  runCheck(name: CheckName): Promise<CheckResult>
  connect(): Promise<{
    windowId: WindowId
    state: AppState
    hostname: string
    platform: string
  }>
  setTitleBar(metrics: TitleBarMetrics): void
  onState(listener: (state: AppState) => void): () => void
  dispatch(action: Action): void
  addHistory(text: string): void
  recentHistory(limit: number): Promise<string[]>
  // Requests for window-local UI from the main process (capture mode, menus).
  onUi(listener: (request: UiRequest) => void): () => void
  market: MarketApi
  broker: BrokerApi
  alerts: AlertsApi
  library: LibraryApi
  claude: ClaudeApi
  research: ResearchApi
}
