import type {
  AskAnswer,
  Handlers,
  MethodMap,
  MethodName,
  WorkerAsk,
  WorkerRequest,
  WorkerResponse
} from '../shared/worker'

const asked = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>()
let nextAsk = 0

// Answers the main process's requests with `handlers`; errors go back as messages.
export function serve<M extends MethodMap<M>>(handlers: Handlers<M>): void {
  process.parentPort.on('message', async ({ data }: { data: WorkerRequest | AskAnswer }) => {
    if ('answer' in data) {
      const pending = asked.get(data.answer)
      asked.delete(data.answer)
      if (data.ok) pending?.resolve(data.value)
      else pending?.reject(new Error(data.error))
      return
    }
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

// Asks the main process for something only it reaches. Only works once serve() is listening.
export function ask<A extends MethodMap<A>, K extends MethodName<A>>(
  method: K,
  ...params: Parameters<A[K]>
): Promise<Awaited<ReturnType<A[K]>>> {
  const id = nextAsk++
  return new Promise((resolve, reject) => {
    asked.set(id, { resolve: resolve as (value: unknown) => void, reject })
    process.parentPort.postMessage({ ask: id, method, params } satisfies WorkerAsk)
  })
}
