import { useEffect, useMemo, useState } from 'react'
import type { NativeChatMessage } from '../../../../shared/native-chat-types'
import type { DashboardCard } from '../../../../shared/dashboard-snapshot'
import { applyTranscriptFrame, conversationItems, fallbackMessages } from './agent-transcript'
import type { ConversationItem } from './agent-transcript'
import { demoTranscript } from './agent-world-demo-monitor'

export type TranscriptSource = 'transcript' | 'fallback' | 'demo'

/** Newest turns to tail; the panel is a peek, not the full history viewer. */
const TRANSCRIPT_LIMIT = 200
let subscriptionSeq = 0

type Feed = { key: string | null; messages: NativeChatMessage[]; failed: boolean; loaded: boolean }
const EMPTY_FEED: Feed = { key: null, messages: [], failed: false, loaded: false }

/**
 * Conversation for the monitor panel. Real agents tail their on-disk session
 * transcript through the existing read-only native-chat IPC (main resolves and
 * checks the .jsonl path); without a session, or on a read error, the card's
 * last prompt/reply stand in. Demo agents get a made-up session.
 */
export function useAgentTranscript(
  card: DashboardCard | null,
  demo: boolean
): { items: ConversationItem[]; source: TranscriptSource; loading: boolean } {
  const paneKey = card?.paneKey
  const agent = card?.agentType
  const sessionId = demo ? undefined : card?.sessionId
  const transcriptPath = card?.transcriptPath
  const key = paneKey && sessionId ? `${paneKey}|${sessionId}|${transcriptPath ?? ''}` : null
  const [feed, setFeed] = useState<Feed>(EMPTY_FEED)
  // Why: a feed from a previous agent/session never leaks into the new one.
  const current = feed.key === key ? feed : EMPTY_FEED

  useEffect(() => {
    if (!key || !agent || !sessionId) {
      return
    }
    subscriptionSeq += 1
    return window.api.nativeChat.subscribe(
      {
        subscriptionId: `agent-world:${subscriptionSeq}`,
        agent,
        sessionId,
        transcriptPath,
        limit: TRANSCRIPT_LIMIT
      },
      (frame) =>
        setFeed((prev) => {
          const base = prev.key === key ? prev : { ...EMPTY_FEED, key }
          if (frame.type === 'snapshot' && frame.error) {
            return { ...base, failed: true, loaded: true }
          }
          return { ...base, messages: applyTranscriptFrame(base.messages, frame), loaded: true }
        })
    )
  }, [key, agent, sessionId, transcriptPath])

  // Why: demo time is fixed per agent so the fake history does not drift on every render.
  const demoNow = useMemo(() => (paneKey ? Date.now() : 0), [paneKey])
  const loading = key !== null && !current.loaded
  return useMemo(() => {
    if (!card) {
      return { items: [], source: 'fallback', loading: false }
    }
    if (demo) {
      return { items: conversationItems(demoTranscript(card, demoNow)), source: 'demo', loading }
    }
    if (key && !current.failed && (loading || current.messages.length > 0)) {
      return { items: conversationItems(current.messages), source: 'transcript', loading }
    }
    return { items: conversationItems(fallbackMessages(card)), source: 'fallback', loading }
  }, [card, demo, demoNow, key, current, loading])
}
