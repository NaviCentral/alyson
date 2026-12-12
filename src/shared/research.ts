import type { NewLibraryItem } from './library'

// The research conversation in Study, on Opus at high effort (docs/PLAN.md, Claude). Claude can
// read market data, the owner's positions and balances, and the web. It has no order tools, and
// what it proposes for the Library is saved only when the user says so.

export interface Conversation {
  id: string
  title: string
  createdAt: number
  updatedAt: number
}

export interface Source {
  title: string
  url: string
}

export type ResearchBlock =
  | { type: 'text'; text: string }
  // A tool Claude used, such as reading quotes, shown so the reply's basis is visible.
  | { type: 'tool'; name: string; summary: string; ok: boolean }
  // A macro or template Claude suggests; the Library keeps it only once the user saves it.
  | { type: 'proposal'; item: NewLibraryItem; why: string }
  | { type: 'sources'; sources: Source[] }

export interface ResearchMessage {
  id: string
  conversationId: string
  role: 'user' | 'assistant'
  blocks: ResearchBlock[]
  createdAt: number
}

export interface ResearchSendRequest {
  // null starts a new conversation.
  conversationId: string | null
  text: string
}

// A reply as it arrives.
export type ResearchUpdate =
  | { type: 'text'; conversationId: string; messageId: string; text: string }
  | { type: 'block'; conversationId: string; messageId: string; block: ResearchBlock }
  | { type: 'done'; conversationId: string; message: ResearchMessage }
  | { type: 'error'; conversationId: string; messageId: string; error: string }

export interface ResearchApi {
  // Newest first.
  conversations(): Promise<Conversation[]>
  messages(conversationId: string): Promise<ResearchMessage[]>
  send(request: ResearchSendRequest): Promise<{ conversationId: string; messageId: string }>
  cancel(conversationId: string): Promise<void>
  remove(conversationId: string): Promise<Conversation[]>
  onUpdate(listener: (update: ResearchUpdate) => void): () => void
}
