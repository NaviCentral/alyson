import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  Conversation,
  ResearchBlock,
  ResearchMessage,
  ResearchUpdate
} from '../../../../shared/research'

// The research panel's state: the conversation list, the conversation open, and its messages
// with the reply arriving. Every window hears every update, so two windows stay in step.

// Electron puts this before the message of an error thrown in the main process.
export const errorText = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

// Kept for the window's lifetime, so switching modules away and back keeps the place. Until the
// user picks one, the panel opens on the latest conversation.
let lastOpen: string | null | undefined

function applyUpdate(messages: ResearchMessage[], update: ResearchUpdate): ResearchMessage[] {
  if (update.type === 'done') {
    const at = messages.findIndex((m) => m.id === update.message.id)
    return at < 0
      ? [...messages, update.message]
      : messages.map((m, i) => (i === at ? update.message : m))
  }
  if (update.type !== 'block') return messages
  let found = false
  const next = messages.map((m) => {
    if (m.id !== update.messageId) return m
    found = true
    const blocks = [...m.blocks]
    blocks[update.index] = update.block
    return { ...m, blocks }
  })
  if (found) return next
  const blocks: ResearchBlock[] = []
  blocks[update.index] = update.block
  return [
    ...messages,
    {
      id: update.messageId,
      conversationId: update.conversationId,
      role: 'assistant',
      blocks,
      createdAt: Date.now(),
      pending: true
    }
  ]
}

// What was loaded, keeping any reply that updates have taken further in the meantime.
function merge(loaded: ResearchMessage[], current: ResearchMessage[]): ResearchMessage[] {
  const byId = new Map(current.map((m) => [m.id, m]))
  return loaded.map((m) => {
    const held = byId.get(m.id)
    return held && m.pending && (!held.pending || held.blocks.length > m.blocks.length) ? held : m
  })
}

export interface Research {
  conversations: Conversation[]
  open: string | null
  messages: ResearchMessage[]
  replying: boolean
  error: string | null
  select(id: string | null): void
  send(text: string): Promise<boolean>
  stop(): void
  remove(id: string): void
}

export function useResearch(): Research {
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [open, setOpen] = useState<string | null>(lastOpen ?? null)
  const [messages, setMessages] = useState<ResearchMessage[]>([])
  const [error, setError] = useState<string | null>(null)
  const openRef = useRef(open)

  const load = useCallback((id: string | null) => {
    openRef.current = id
    lastOpen = id
    setOpen(id)
    setError(null)
    if (!id) {
      setMessages([])
      return
    }
    window.api.research
      .messages(id)
      .then((loaded) => {
        if (openRef.current === id) setMessages((current) => merge(loaded, current))
      })
      .catch((e) => setError(errorText(e)))
  }, [])

  useEffect(() => {
    const off = window.api.research.onUpdate((update) => {
      if (update.type === 'conversations') {
        setConversations(update.conversations)
        if (openRef.current && !update.conversations.some((c) => c.id === openRef.current)) {
          load(null)
        }
      } else if (update.conversationId === openRef.current) {
        setMessages((current) => applyUpdate(current, update))
      }
    })
    window.api.research
      .conversations()
      .then((list) => {
        setConversations(list)
        const id = lastOpen === undefined ? (list[0]?.id ?? null) : openRef.current
        load(id && list.some((c) => c.id === id) ? id : null)
      })
      .catch((e) => setError(errorText(e)))
    return off
  }, [load])

  const replying =
    (open !== null && conversations.some((c) => c.id === open && c.replying)) ||
    messages.some((m) => m.pending)

  const send = useCallback(async (text: string): Promise<boolean> => {
    setError(null)
    try {
      const { conversationId } = await window.api.research.send({
        conversationId: openRef.current,
        text
      })
      if (conversationId !== openRef.current) {
        setMessages([])
        openRef.current = conversationId
      }
      lastOpen = conversationId
      setOpen(conversationId)
      const loaded = await window.api.research.messages(conversationId)
      if (openRef.current === conversationId) setMessages((current) => merge(loaded, current))
      return true
    } catch (e) {
      setError(errorText(e))
      return false
    }
  }, [])

  const stop = useCallback(() => {
    if (openRef.current) window.api.research.cancel(openRef.current).catch(() => {})
  }, [])

  const remove = useCallback(
    (id: string) => {
      window.api.research
        .remove(id)
        .then((list) => {
          setConversations(list)
          if (openRef.current === id) load(null)
        })
        .catch((e) => setError(errorText(e)))
    },
    [load]
  )

  return { conversations, open, messages, replying, error, select: load, send, stop, remove }
}
