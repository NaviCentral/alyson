import type { CheckName, CheckResult } from './checks'
import type { AppState } from './state'

export interface ServiceMethods {
  check(name: CheckName): CheckResult
  loadState(displayKey: string): Partial<AppState> | null
  saveState(state: AppState): void
  addHistory(text: string): void
  recentHistory(limit: number): string[]
}

export type ServiceMethod = keyof ServiceMethods

export interface ServiceRequest<M extends ServiceMethod = ServiceMethod> {
  id: number
  method: M
  params: Parameters<ServiceMethods[M]>
}

export type ServiceResponse =
  { id: number; ok: true; value: unknown } | { id: number; ok: false; error: string }
