import { ipcMain } from 'electron'
import type { ResearchSendRequest } from '../shared/research'
import { brokerCall } from './broker'
import { toWindows } from './channels'
import { answerServices, call, onServiceEvent } from './services'

// Longer than any question typed into the research panel.
const MAX_TEXT = 8000

function checkSend(input: unknown): ResearchSendRequest | null {
  if (typeof input !== 'object' || input === null) return null
  const { conversationId, text } = input as Record<string, unknown>
  if (conversationId !== null && typeof conversationId !== 'string') return null
  if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT) return null
  return { conversationId, text: text.trim() }
}

const notBuilt = (): never => {
  throw new Error('Not built yet')
}

export function startResearch(): void {
  onServiceEvent((event) => {
    if (event.event === 'research') toWindows('research:update', event.update)
  })
  // Stream R: quotes subscribe what is not streaming and wait briefly; the portfolio replaces
  // account numbers with names before anything goes to Claude.
  answerServices({
    quotes: notBuilt,
    chain: (symbol) => brokerCall('chain', symbol),
    portfolio: notBuilt
  })

  ipcMain.handle('research:conversations', () => call('researchConversations'))
  ipcMain.handle('research:messages', (_, id: unknown) =>
    typeof id === 'string' ? call('researchMessages', id) : []
  )
  ipcMain.handle('research:send', (_, input: unknown) => {
    const request = checkSend(input)
    if (!request) throw new Error('Nothing to send')
    return call('researchSend', request)
  })
  ipcMain.handle('research:cancel', (_, id: unknown) =>
    typeof id === 'string' ? call('researchCancel', id) : undefined
  )
  ipcMain.handle('research:remove', (_, id: unknown) =>
    typeof id === 'string' ? call('researchDelete', id) : call('researchConversations')
  )
}
