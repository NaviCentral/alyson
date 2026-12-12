import type { DatabaseSync } from 'node:sqlite'
import type { Conversation, ResearchBlock, ResearchMessage } from '../../shared/research'
import { transaction } from '../db'

// Conversations and their messages. A conversation keeps the Agent SDK session it continues, so
// the next question resumes it instead of sending the whole thread again.

export interface StoredConversation extends Omit<Conversation, 'replying'> {
  sessionId: string | null
}

interface ConversationRow {
  id: string
  title: string
  session_id: string | null
  created_at: number
  updated_at: number
}

interface MessageRow {
  id: string
  conversation_id: string
  role: ResearchMessage['role']
  blocks: string
  created_at: number
}

const toConversation = (row: ConversationRow): StoredConversation => ({
  id: row.id,
  title: row.title,
  sessionId: row.session_id,
  createdAt: row.created_at,
  updatedAt: row.updated_at
})

const toMessage = (row: MessageRow): ResearchMessage => ({
  id: row.id,
  conversationId: row.conversation_id,
  role: row.role,
  blocks: JSON.parse(row.blocks) as ResearchBlock[],
  createdAt: row.created_at
})

const TITLE_LENGTH = 60

// A new conversation is named after its first question, cut at a word near TITLE_LENGTH.
export function titleFrom(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim()
  if (line.length <= TITLE_LENGTH) return line
  const cut = line.slice(0, TITLE_LENGTH)
  const space = cut.lastIndexOf(' ')
  return `${(space > TITLE_LENGTH / 2 ? cut.slice(0, space) : cut).replace(/[\s,.;:]+$/, '')}…`
}

// Newest first.
export function listConversations(db: DatabaseSync): StoredConversation[] {
  const rows = db
    .prepare('SELECT * FROM research_conversations ORDER BY updated_at DESC, created_at DESC')
    .all() as unknown as ConversationRow[]
  return rows.map(toConversation)
}

export function getConversation(db: DatabaseSync, id: string): StoredConversation | null {
  const row = db.prepare('SELECT * FROM research_conversations WHERE id = ?').get(id) as
    ConversationRow | undefined
  return row ? toConversation(row) : null
}

export function createConversation(
  db: DatabaseSync,
  id: string,
  title: string,
  now: number
): StoredConversation {
  db.prepare(
    `INSERT INTO research_conversations (id, title, session_id, created_at, updated_at)
     VALUES (?, ?, NULL, ?, ?)`
  ).run(id, title, now, now)
  return { id, title, sessionId: null, createdAt: now, updatedAt: now }
}

export function setSessionId(db: DatabaseSync, id: string, sessionId: string | null): void {
  db.prepare('UPDATE research_conversations SET session_id = ? WHERE id = ?').run(sessionId, id)
}

// Saves a message and moves its conversation to the top of the list.
export function addMessage(db: DatabaseSync, message: ResearchMessage): void {
  transaction(db, () => {
    db.prepare(
      `INSERT INTO research_messages (id, conversation_id, role, blocks, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(
      message.id,
      message.conversationId,
      message.role,
      JSON.stringify(message.blocks),
      message.createdAt
    )
    db.prepare(
      'UPDATE research_conversations SET updated_at = MAX(updated_at, ?) WHERE id = ?'
    ).run(message.createdAt, message.conversationId)
  })
}

// Oldest first.
export function listMessages(db: DatabaseSync, conversationId: string): ResearchMessage[] {
  const rows = db
    .prepare('SELECT * FROM research_messages WHERE conversation_id = ? ORDER BY created_at, rowid')
    .all(conversationId) as unknown as MessageRow[]
  return rows.map(toMessage)
}

// Messages are deleted here too, not left to the foreign key, which only acts on a connection
// that turned foreign keys on.
export function deleteConversation(db: DatabaseSync, id: string): void {
  transaction(db, () => {
    db.prepare('DELETE FROM research_messages WHERE conversation_id = ?').run(id)
    db.prepare('DELETE FROM research_conversations WHERE id = ?').run(id)
  })
}
