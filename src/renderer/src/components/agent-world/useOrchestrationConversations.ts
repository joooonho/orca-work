import { useEffect, useRef } from 'react'
import type { DashboardCard } from '../../../../shared/dashboard-snapshot'
import {
  conversationsFromMessages,
  isWorldMessageRow,
  type WorldConversation,
  type WorldRoomNotice
} from './orchestration-world-events'

const POLL_MS = 2500
const INBOX_LIMIT = 25

/**
 * Poll the read-only orchestration inbox (it never flips read bits) and report
 * new agent-to-agent messages. The first poll only sets the baseline so opening
 * the world doesn't replay old history.
 */
export function useOrchestrationConversations(
  enabled: boolean,
  cards: readonly DashboardCard[],
  onConversations: (conversations: WorldConversation[]) => void,
  /** Messenger-room notices the room watcher sent a PM (`room:<ref>` senders). */
  onRoomNotices?: (notices: WorldRoomNotice[]) => void
): void {
  const cardsRef = useRef(cards)
  const callbackRef = useRef(onConversations)
  const noticesRef = useRef(onRoomNotices)
  useEffect(() => {
    cardsRef.current = cards
    callbackRef.current = onConversations
    noticesRef.current = onRoomNotices
  })

  useEffect(() => {
    if (!enabled) {
      return
    }
    let disposed = false
    let lastSequence: number | null = null
    const poll = async (): Promise<void> => {
      try {
        const response = await window.api.runtime.call({
          method: 'orchestration.inbox',
          params: { limit: INBOX_LIMIT }
        })
        if (disposed || !response.ok) {
          return
        }
        const result = response.result as { messages?: unknown[] } | undefined
        const rows = (result?.messages ?? []).filter(isWorldMessageRow)
        if (lastSequence === null) {
          lastSequence = rows.reduce((max, row) => Math.max(max, row.sequence), 0)
          return
        }
        const next = conversationsFromMessages(rows, cardsRef.current, lastSequence)
        lastSequence = next.lastSequence
        if (next.conversations.length > 0) {
          callbackRef.current(next.conversations)
        }
        if (next.roomNotices.length > 0) {
          noticesRef.current?.(next.roomNotices)
        }
      } catch {
        // Runtime may be restarting; the next tick retries.
      }
    }
    void poll()
    const timer = window.setInterval(() => void poll(), POLL_MS)
    return () => {
      disposed = true
      window.clearInterval(timer)
    }
  }, [enabled])
}
