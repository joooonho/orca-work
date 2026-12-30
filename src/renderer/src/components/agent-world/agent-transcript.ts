import type { NativeChatSubscriptionFrame } from '../../../../preload/api-types'
import {
  isTextBlock,
  type NativeChatBlock,
  type NativeChatMessage
} from '../../../../shared/native-chat-types'
import type { DashboardCard } from '../../../../shared/dashboard-snapshot'
import { orderNativeChatMessages } from '../native-chat/native-chat-message-grouping'
import { stripNoiseMessages } from '../native-chat/native-chat-noise'
import { foldToolMessages, splitNativeChatBlocks } from '../native-chat/native-chat-tool-fold'

/** One messenger row in the monitor's Conversation tab. */
export type ConversationItem = {
  id: string
  side: 'user' | 'agent'
  /** Markdown body; empty when the turn only ran tools. */
  markdown: string
  /** Tool calls/results of the turn, rendered as a collapsible card. */
  tools: NativeChatBlock[]
  timestamp: number | null
}

/** Cap so a very long session cannot grow the panel's state without bound. */
export const TRANSCRIPT_MAX_MESSAGES = 600

/** Fold one native-chat subscription frame into the current message list. */
export function applyTranscriptFrame(
  current: readonly NativeChatMessage[],
  frame: NativeChatSubscriptionFrame
): NativeChatMessage[] {
  if (frame.type !== 'appended') {
    return frame.messages.slice(-TRANSCRIPT_MAX_MESSAGES)
  }
  // Why: appends can re-deliver a streaming message under the same id; replace it in place.
  const byId = new Map(current.map((m, i) => [m.id, i]))
  const next = [...current]
  for (const message of frame.messages) {
    const at = byId.get(message.id)
    if (at === undefined) {
      byId.set(message.id, next.length)
      next.push(message)
    } else {
      next[at] = message
    }
  }
  return next.slice(-TRANSCRIPT_MAX_MESSAGES)
}

function markdownOf(blocks: readonly NativeChatBlock[]): string {
  return blocks
    .filter(isTextBlock)
    .map((b) => b.text.trim())
    .filter(Boolean)
    .join('\n\n')
}

/** Messages → messenger rows: ordered, noise stripped, tool-only turns folded into their reply. */
export function conversationItems(messages: readonly NativeChatMessage[]): ConversationItem[] {
  // Why: reasoning and system records are provider internals; drop them before folding
  // so a tool result after a reasoning record still joins the reply it belongs to.
  const visible = stripNoiseMessages(orderNativeChatMessages([...messages])).filter(
    (m) => m.role !== 'reasoning' && m.role !== 'system'
  )
  const items: ConversationItem[] = []
  for (const message of foldToolMessages(visible)) {
    const { prose, tools } = splitNativeChatBlocks(message.blocks)
    const markdown = markdownOf(prose)
    if (!markdown && tools.length === 0) {
      continue
    }
    items.push({
      id: message.id,
      // Why: Claude logs tool results as user records; only real prompts sit on the user side.
      side: message.role === 'user' && markdown ? 'user' : 'agent',
      markdown,
      tools,
      timestamp: message.timestamp
    })
  }
  return items
}

/** Last prompt and reply from the card, for agents whose transcript cannot be read. */
export function fallbackMessages(card: DashboardCard): NativeChatMessage[] {
  const at = card.stateChangedAt || card.startedAt || null
  const messages: NativeChatMessage[] = []
  const prompt = card.lastUserMessage ?? card.task
  if (prompt) {
    messages.push({
      id: `${card.paneKey}:prompt`,
      role: 'user',
      blocks: [{ type: 'text', text: prompt }],
      timestamp: card.startedAt || null,
      source: 'hook'
    })
  }
  if (card.lastAgentMessage) {
    messages.push({
      id: `${card.paneKey}:reply`,
      role: 'assistant',
      blocks: [{ type: 'text', text: card.lastAgentMessage }],
      timestamp: at,
      source: 'hook'
    })
  }
  return messages
}
