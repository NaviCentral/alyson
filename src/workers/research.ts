import type { DatabaseSync } from 'node:sqlite'
import type {
  Conversation,
  ResearchMessage,
  ResearchSendRequest,
  ResearchUpdate
} from '../shared/research'

// The research conversation on Opus at high effort (stream R). Replies stream out through
// `update`; market data and the portfolio come from the main process through ask().
export class ResearchService {
  constructor(
    readonly db: () => DatabaseSync,
    readonly dataDir: string,
    readonly update: (update: ResearchUpdate) => void
  ) {}

  conversations(): Conversation[] {
    return []
  }

  messages(conversationId: string): ResearchMessage[] {
    void conversationId
    return []
  }

  send(request: ResearchSendRequest): { conversationId: string; messageId: string } {
    void request
    throw new Error('The research conversation is not built yet')
  }

  cancel(conversationId: string): void {
    void conversationId
  }

  remove(conversationId: string): Conversation[] {
    void conversationId
    return []
  }
}
