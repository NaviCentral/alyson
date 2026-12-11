import { app, utilityProcess, type UtilityProcess } from 'electron'
import servicesPath from '../workers/services?modulePath'
import type { ServiceMethod, ServiceMethods, ServiceResponse } from '../shared/services'

interface Pending {
  resolve(value: unknown): void
  reject(error: Error): void
}

let worker: UtilityProcess | undefined
let nextId = 0
const pending = new Map<number, Pending>()

function services(): UtilityProcess {
  if (worker) return worker
  worker = utilityProcess.fork(servicesPath, [app.getPath('userData')], {
    serviceName: 'Alyson services'
  })
  worker.on('message', (response: ServiceResponse) => {
    const call = pending.get(response.id)
    pending.delete(response.id)
    if (response.ok) call?.resolve(response.value)
    else call?.reject(new Error(response.error))
  })
  worker.on('exit', (code) => {
    worker = undefined
    for (const call of pending.values()) call.reject(new Error(`Services process exited (${code})`))
    pending.clear()
  })
  return worker
}

export function call<M extends ServiceMethod>(
  method: M,
  ...params: Parameters<ServiceMethods[M]>
): Promise<ReturnType<ServiceMethods[M]>> {
  const id = nextId++
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve: resolve as (value: unknown) => void, reject })
    services().postMessage({ id, method, params })
  })
}

export function stopServices(): void {
  worker?.kill()
}
