import { describe, expect, it } from 'vitest'
import type { NativeChatMessage } from '../../../../shared/native-chat-types'
import { worldTestCard } from '../../../../shared/agent-world-test-cards'
import {
  applyTranscriptFrame,
  conversationItems,
  fallbackMessages,
  TRANSCRIPT_MAX_MESSAGES
} from './agent-transcript'
import { demoTerminalLine, demoTranscript } from './agent-world-demo-monitor'

function msg(id: string, role: NativeChatMessage['role'], text: string, at: number) {
  return {
    id,
    role,
    blocks: [{ type: 'text', text }],
    timestamp: at,
    source: 'transcript'
  } satisfies NativeChatMessage
}

describe('applyTranscriptFrame', () => {
  it('replaces on snapshots and merges appends by id', () => {
    const base = applyTranscriptFrame([], {
      type: 'snapshot',
      messages: [msg('1', 'user', 'hi', 1)],
      hasMore: false
    })
    const next = applyTranscriptFrame(base, {
      type: 'appended',
      messages: [msg('2', 'assistant', 'partial', 2)]
    })
    const streamed = applyTranscriptFrame(next, {
      type: 'appended',
      messages: [msg('2', 'assistant', 'final', 2)]
    })
    expect(streamed.map((m) => m.id)).toEqual(['1', '2'])
    expect(streamed[1].blocks[0]).toEqual({ type: 'text', text: 'final' })
  })

  it('keeps only the newest messages', () => {
    const many = Array.from({ length: TRANSCRIPT_MAX_MESSAGES + 5 }, (_, i) =>
      msg(String(i), 'user', 'x', i)
    )
    const out = applyTranscriptFrame([], { type: 'replacement', messages: many, hasMore: true })
    expect(out).toHaveLength(TRANSCRIPT_MAX_MESSAGES)
    expect(out[0].id).toBe('5')
  })
})

describe('conversationItems', () => {
  it('orders turns, folds tool-only records into the reply and drops reasoning', () => {
    const items = conversationItems([
      msg('b', 'assistant', 'Reading the file.', 2),
      msg('a', 'user', 'Fix the bug', 1),
      msg('r', 'reasoning', 'thinking…', 3),
      {
        id: 't',
        role: 'user',
        blocks: [{ type: 'tool-result', output: 'ok' }],
        timestamp: 4,
        source: 'transcript'
      }
    ])
    expect(items.map((i) => [i.id, i.side])).toEqual([
      ['a', 'user'],
      ['b', 'agent']
    ])
    expect(items[1].tools).toHaveLength(1)
  })
})

describe('fallback and demo transcripts', () => {
  it('builds the last prompt and reply from the card', () => {
    const card = worldTestCard({
      paneKey: 'p',
      task: 'Ship it',
      lastAgentMessage: 'Done.',
      startedAt: 10,
      stateChangedAt: 20
    })
    const items = conversationItems(fallbackMessages(card))
    expect(items.map((i) => [i.side, i.markdown])).toEqual([
      ['user', 'Ship it'],
      ['agent', 'Done.']
    ])
  })

  it('gives every demo agent a transcript with a tool run and a looping terminal', () => {
    const card = worldTestCard({ paneKey: 'demo-1', task: '작업', lastAgentMessage: '끝' })
    const items = conversationItems(demoTranscript(card, 1_000_000))
    expect(items.some((i) => i.tools.length > 0)).toBe(true)
    expect(items.at(-1)?.markdown).toBe('끝')
    expect(demoTerminalLine(card, 0)).toBe(demoTerminalLine(card, 15))
    expect(demoTerminalLine(card, 1)).not.toContain('{file}')
  })
})
