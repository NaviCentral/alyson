import type { NewLibraryItem } from './library'

// The research conversation in Study, on Opus at high effort (docs/PLAN.md, Claude). Claude can
// read market data, the owner's positions and balances, and the web. It has no order tools, and
// what it proposes for the Library is saved only when the user says so.

export interface Conversation {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  // Claude is answering in it now.
  replying: boolean
}

export interface Source {
  title: string
  url: string
}

export type ResearchBlock =
  | { type: 'text'; text: string }
  // A tool Claude used, such as reading quotes, shown so the reply's basis is visible. `name` is
  // for the reader ("Quotes", "Web search"), `summary` what it asked for ("SPY, QQQ").
  | { type: 'tool'; name: string; summary: string; ok: boolean }
  // A macro or template Claude suggests; the Library keeps it only once the user saves it.
  | { type: 'proposal'; item: NewLibraryItem; why: string }
  | { type: 'sources'; sources: Source[] }
  // Why a reply ended early: the user stopped it, or it failed, for example at a usage limit.
  | { type: 'stopped' }
  | { type: 'error'; error: string }

export interface ResearchMessage {
  id: string
  conversationId: string
  role: 'user' | 'assistant'
  blocks: ResearchBlock[]
  createdAt: number
  // A reply still arriving. It is saved when it ends.
  pending?: boolean
}

export interface ResearchSendRequest {
  // null starts a new conversation.
  conversationId: string | null
  text: string
}

// A reply as it arrives. A block update carries the whole block at that index as it is now, so
// a window that opens partway through a reply catches up from the next one.
export type ResearchUpdate =
  | {
      type: 'block'
      conversationId: string
      messageId: string
      index: number
      block: ResearchBlock
    }
  | { type: 'done'; conversationId: string; message: ResearchMessage }
  // Every conversation, newest first, after one starts, changes or is deleted.
  | { type: 'conversations'; conversations: Conversation[] }

export interface ResearchApi {
  // Newest first.
  conversations(): Promise<Conversation[]>
  // Oldest first, ending with the reply still arriving, if there is one.
  messages(conversationId: string): Promise<ResearchMessage[]>
  // messageId is the reply's; the question is saved before this answers.
  send(request: ResearchSendRequest): Promise<{ conversationId: string; messageId: string }>
  cancel(conversationId: string): Promise<void>
  remove(conversationId: string): Promise<Conversation[]>
  onUpdate(listener: (update: ResearchUpdate) => void): () => void
}
