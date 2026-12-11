import { app, utilityProcess, type UtilityProcess } from 'electron'
import servicesPath from '../workers/services?modulePath'
import type { CheckName, CheckResult, ServiceResponse } from '../shared/checks'

let worker: UtilityProcess | undefined
let nextId = 0
const pending = new Map<number, (result: CheckResult) => void>()

function services(): UtilityProcess {
  if (worker) return worker
  worker = utilityProcess.fork(servicesPath, [app.getPath('userData')], {
    serviceName: 'Alyson services'
  })
  worker.on('message', ({ id, result }: ServiceResponse) => {
    pending.get(id)?.(result)
    pending.delete(id)
  })
  worker.on('exit', (code) => {
    worker = undefined
    for (const [id, resolve] of pending) {
      resolve({ name: 'sqlite', ok: false, detail: `Services process exited (${code})`, ms: 0 })
      pending.delete(id)
    }
  })
  return worker
}

export function runCheck(check: CheckName): Promise<CheckResult> {
  const id = nextId++
  return new Promise((resolve) => {
    pending.set(id, (result) => resolve({ ...result, name: check }))
    services().postMessage({ id, check })
  })
}

export function stopServices(): void {
  worker?.kill()
}
