import type {
  AlertFiring,
  AlertLogEntry,
  AlertRule,
  AlertRuleChanges,
  NewAlertRule
} from './alerts'
import type { Balance, CandlePeriod, Greeks, OptionChain, Position, Quote } from './broker'
import type { Bar, Range } from './chart'
import type { LibraryItem, NewLibraryItem } from './library'
import type { DailyBars, DailyBarsOptions, DailyBarsUpdate } from './market'
import type { CheckName, CheckResult } from './checks'
import type { Conversation, ResearchMessage, ResearchSendRequest, ResearchUpdate } from './research'
import type { AppState, WindowId } from './state'
import type { TranslateRequest, TranslateResult } from './translate'

export interface WindowPlacement {
  // Bounds when neither maximized nor full screen, in screen coordinates.
  bounds: { x: number; y: number; width: number; height: number }
  maximized: boolean
  fullScreen: boolean
}

export interface ServiceMethods {
  // The decrypted key lives only in the main process and in the worker's memory.
  setMassiveKey(key: string | null): void
  getDailyBars(symbol: string, range: Range, options: DailyBarsOptions): DailyBars
  getWatchlist(): string[]

  check(name: CheckName): CheckResult
  loadState(displayKey: string): Partial<AppState> | null
  saveState(state: AppState): void
  addHistory(text: string): void
  recentHistory(limit: number): string[]
  getWindowPlacement(displayKey: string, windowId: WindowId): WindowPlacement | null
  saveWindowPlacement(displayKey: string, windowId: WindowId, placement: WindowPlacement): void

  // Each change returns every rule as it is after the change.
  alertRules(): AlertRule[]
  addAlertRule(rule: NewAlertRule): AlertRule[]
  updateAlertRule(id: string, changes: AlertRuleChanges): AlertRule[]
  deleteAlertRule(id: string): AlertRule[]
  logAlert(firing: AlertFiring): AlertLogEntry
  // Newest first.
  alertLog(limit: number): AlertLogEntry[]

  // Each change returns every item as it is after the change, sorted by name. The main process
  // checks items before they reach here.
  libraryItems(): LibraryItem[]
  addLibraryItem(item: NewLibraryItem): LibraryItem[]
  updateLibraryItem(id: string, item: NewLibraryItem): LibraryItem[]
  deleteLibraryItem(id: string): LibraryItem[]

  translate(request: TranslateRequest): TranslateResult

  // Newest first.
  researchConversations(): Conversation[]
  researchMessages(conversationId: string): ResearchMessage[]
  // Answers at once; the reply arrives as research events.
  researchSend(request: ResearchSendRequest): { conversationId: string; messageId: string }
  researchCancel(conversationId: string): void
  researchDelete(conversationId: string): Conversation[]
}

// Sent by the services worker without a request, such as a background fetch finishing.
export type ServiceEvent =
  { event: 'dailyBars'; update: DailyBarsUpdate } | { event: 'research'; update: ResearchUpdate }

// One account as the research conversation sees it. `account`, here and in the balance and each
// position, is the account's name and the last four characters of its number: full account
// numbers never go to Claude (CLAUDE.md, Secrets), so the main process replaces them.
export interface ResearchAccount {
  account: string
  balance: Balance | null
  positions: Position[]
}

// What the services worker asks the main process for, because only the main process reaches
// the broker process: market data and the portfolio for the research conversation. Each fails
// with the reason when no market data stream or broker is connected.
export interface ServiceAsks {
  // The latest quote for each symbol, waiting briefly for any not yet streaming.
  quotes(symbols: string[]): Quote[]
  chain(symbol: string): OptionChain
  // Quotes and greeks for option streamer symbols, waiting briefly as quotes() does.
  options(streamerSymbols: string[]): { quotes: Quote[]; greeks: Greeks[] }
  // Streamed bars from `from` (milliseconds) to now. `complete` is false when the history had
  // not all arrived in the time waited.
  candles(symbol: string, period: CandlePeriod, from: number): { bars: Bar[]; complete: boolean }
  portfolio(): ResearchAccount[]
}
