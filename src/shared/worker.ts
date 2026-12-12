// The request and response protocol between the main process and each utility process.

// A utility process's methods, as an interface of functions.
export type MethodMap<M> = { [K in keyof M]: (...params: never[]) => unknown }

export type MethodName<M> = keyof M & string

export interface WorkerRequest {
  id: number
  method: string
  params: unknown[]
}

export type WorkerResponse =
  { id: number; ok: true; value: unknown } | { id: number; ok: false; error: string }

// A utility process asking the main process for something only it reaches, such as another
// process's data, and the answer. Kept apart from requests by their field names.
export interface WorkerAsk {
  ask: number
  method: string
  params: unknown[]
}

export type AskAnswer =
  { answer: number; ok: true; value: unknown } | { answer: number; ok: false; error: string }

// Implementations may be async; the caller always gets a promise.
export type Handlers<M extends MethodMap<M>> = {
  [K in keyof M]: M[K] extends (...params: infer P) => infer R
    ? (...params: P) => R | Promise<R>
    : never
}
