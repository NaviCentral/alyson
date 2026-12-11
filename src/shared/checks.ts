export const CHECK_NAMES = ['sqlite', 'claude-binary', 'claude-login'] as const

export type CheckName = (typeof CHECK_NAMES)[number]

export interface CheckResult {
  name: CheckName
  ok: boolean
  detail: string
  ms: number
}

export interface ServiceRequest {
  id: number
  check: CheckName
}

export interface ServiceResponse {
  id: number
  result: CheckResult
}

export interface AlysonApi {
  runCheck(name: CheckName): Promise<CheckResult>
}
