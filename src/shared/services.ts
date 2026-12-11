import type { Range } from './chart'
import type { DailyBars, DailyBarsOptions, DailyBarsUpdate } from './market'
import type { CheckName, CheckResult } from './checks'
import type { AppState, WindowId } from './state'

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
}

// Sent by the services worker without a request, such as a background fetch finishing.
export type ServiceEvent = { event: 'dailyBars'; update: DailyBarsUpdate }

export type ServiceMethod = keyof ServiceMethods

export interface ServiceRequest<M extends ServiceMethod = ServiceMethod> {
  id: number
  method: M
  params: Parameters<ServiceMethods[M]>
}

export type ServiceResponse =
  { id: number; ok: true; value: unknown } | { id: number; ok: false; error: string }
