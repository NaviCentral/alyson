import { utilityProcess, type UtilityProcess } from 'electron'
import type {
  AskAnswer,
  Handlers,
  MethodMap,
  MethodName,
  WorkerAsk,
  WorkerResponse
} from '../shared/worker'

interface Pending {
  resolve(value: unknown): void
  reject(error: Error): void
}

export interface WorkerHandle<M extends MethodMap<M>, E extends { event: string }, A = object> {
  call<K extends MethodName<M>>(
    method: K,
    ...params: Parameters<M[K]>
  ): Promise<Awaited<ReturnType<M[K]>>>
  onEvent(listener: (event: E) => void): () => void
  // Runs each time the process starts, before any call reaches it, so it can be handed what it
  // keeps only in memory (such as a decrypted key) again after a restart.
  onStarted(listener: () => void): () => void
  // What the process may ask the main process for; one set of handlers for its lifetime.
  answer(handlers: A extends MethodMap<A> ? Handlers<A> : never): void
  stop(): void
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error))

// A utility process started on first use and again on the first call after it exits.
export function workerHandle<M extends MethodMap<M>, E extends { event: string }, A = object>(
  modulePath: string,
  serviceName: string,
  args: () => string[]
): WorkerHandle<M, E, A> {
  let worker: UtilityProcess | undefined
  // Set by stop(): the app is quitting, so calls left unanswered are dropped, not failed.
  let stopped = false
  let nextId = 0
  const pending = new Map<number, Pending>()
  const eventListeners = new Set<(event: E) => void>()
  const startListeners = new Set<() => void>()
  let answers: Record<string, (...params: unknown[]) => unknown> = {}

  async function reply(child: UtilityProcess, { ask, method, params }: WorkerAsk): Promise<void> {
    let answer: AskAnswer
    try {
      const handler = answers[method]
      if (typeof handler !== 'function') throw new Error(`Nothing answers ${method}`)
      answer = { answer: ask, ok: true, value: await handler(...params) }
    } catch (error) {
      answer = { answer: ask, ok: false, error: message(error) }
    }
    if (worker === child) child.postMessage(answer)
  }

  function start(): UtilityProcess {
    if (worker) return worker
    const child = (worker = utilityProcess.fork(modulePath, args(), { serviceName }))
    child.on('message', (message: WorkerResponse | WorkerAsk | E) => {
      if ('event' in message) {
        for (const listener of eventListeners) listener(message)
        return
      }
      if ('ask' in message) {
        void reply(child, message)
        return
      }
      const call = pending.get(message.id)
      pending.delete(message.id)
      if (message.ok) call?.resolve(message.value)
      else call?.reject(new Error(message.error))
    })
    child.on('exit', (code) => {
      if (worker === child) worker = undefined
      if (!stopped) {
        for (const call of pending.values())
          call.reject(new Error(`${serviceName} exited (${code})`))
      }
      pending.clear()
    })
    for (const listener of startListeners) listener()
    return child
  }

  return {
    call(method, ...params) {
      const id = nextId++
      return new Promise((resolve, reject) => {
        // Never start the process again while the app is quitting.
        if (stopped) return
        pending.set(id, { resolve: resolve as (value: unknown) => void, reject })
        start().postMessage({ id, method, params })
      })
    },
    onEvent(listener) {
      eventListeners.add(listener)
      return () => eventListeners.delete(listener)
    },
    onStarted(listener) {
      startListeners.add(listener)
      return () => startListeners.delete(listener)
    },
    answer(handlers) {
      answers = handlers as typeof answers
    },
    stop() {
      stopped = true
      worker?.kill()
    }
  }
}
