import type { Handlers, MethodMap, WorkerRequest, WorkerResponse } from '../shared/worker'

// Answers the main process's requests with `handlers`; errors go back as messages.
export function serve<M extends MethodMap<M>>(handlers: Handlers<M>): void {
  process.parentPort.on('message', async ({ data }: { data: WorkerRequest }) => {
    let response: WorkerResponse
    try {
      const handler = handlers[data.method as keyof M] as (...params: unknown[]) => unknown
      if (typeof handler !== 'function') throw new Error(`Unknown method ${data.method}`)
      response = { id: data.id, ok: true, value: await handler(...data.params) }
    } catch (error) {
      response = {
        id: data.id,
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      }
    }
    process.parentPort.postMessage(response)
  })
}

// Sends an event the main process did not ask for, such as a fetch finishing.
export function emit<E extends { event: string }>(event: E): void {
  process.parentPort.postMessage(event)
}
