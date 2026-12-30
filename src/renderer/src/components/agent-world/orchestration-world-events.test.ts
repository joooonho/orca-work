import { describe, expect, it } from 'vitest'
import { worldTestCard as card } from '../../../../shared/agent-world-test-cards'
import {
  conversationsFromMessages,
  isWorldMessageRow,
  planWorldEvents
} from './orchestration-world-events'

const cards = [
  card({ paneKey: 'pa', terminalHandle: 'term_a' }),
  card({ paneKey: 'pb', terminalHandle: 'term_b' })
]

function row(sequence: number, extra: Record<string, unknown> = {}) {
  return {
    from_handle: 'term_a',
    to_handle: 'term_b',
    subject: `s${sequence}`,
    type: 'dispatch',
    sequence,
    ...extra
  }
}

describe('conversationsFromMessages', () => {
  it('maps new rows to walk-over conversations in sequence order', () => {
    const result = conversationsFromMessages([row(5), row(4), row(2)], cards, 3)
    expect(result.lastSequence).toBe(5)
    expect(result.conversations.map((c) => c.text)).toEqual(['s4', 's5'])
    expect(result.conversations[0]).toMatchObject({ from: 'pa', to: 'pb', reply: '👍' })
  })

  it('skips heartbeats, unknown handles, and self-messages but still advances', () => {
    const result = conversationsFromMessages(
      [
        row(1, { type: 'heartbeat' }),
        row(2, { to_handle: 'term_x' }),
        row(3, { to_handle: 'term_a' })
      ],
      cards,
      0
    )
    expect(result).toEqual({ conversations: [], roomNotices: [], lastSequence: 3 })
  })

  it('prefers sender_pane_key over the handle lookup', () => {
    const result = conversationsFromMessages(
      [row(1, { from_handle: 'gone', sender_pane_key: 'pa', type: 'worker_done' })],
      cards,
      0
    )
    expect(result.conversations[0]).toMatchObject({ from: 'pa', reply: '✅' })
  })

  it('marks report-back types as phone calls and keeps dispatches as desk visits', () => {
    const types = ['dispatch', 'worker_done', 'merge_ready', 'escalation', 'status', 'handoff']
    const result = conversationsFromMessages(
      types.map((type, i) => row(i + 1, { type })),
      cards,
      0
    )
    expect(result.conversations.map((c) => c.call === true)).toEqual([
      false,
      true,
      true,
      true,
      true,
      false
    ])
  })

  it('validates row shape', () => {
    expect(isWorldMessageRow(row(1))).toBe(true)
    expect(isWorldMessageRow({ from_handle: 'a' })).toBe(false)
  })
})

describe('planWorldEvents', () => {
  it('turns a PM messaging several agents at once into a meeting', () => {
    const plan = planWorldEvents(
      [
        { from: 'pm', to: 'a', text: 'kickoff', reply: '👍' },
        { from: 'pm', to: 'b', text: 'kickoff', reply: '👍' },
        { from: 'a', to: 'b', text: 'hi', reply: '👍' }
      ],
      new Set(['pm'])
    )
    expect(plan.meetings).toEqual([{ ids: ['pm', 'a', 'b'], topic: 'kickoff', room: 'pm' }])
    expect(plan.conversations.map((c) => c.from)).toEqual(['a'])
  })

  it('calls an executive boardroom meeting when anyone messages two or more PMs', () => {
    const pms = new Set(['pm1', 'pm2', 'pm3'])
    const plan = planWorldEvents(
      [
        { from: 'doc', to: 'pm1', text: 'roadmap', reply: '👍' },
        { from: 'doc', to: 'pm2', text: 'roadmap', reply: '👍' },
        { from: 'doc', to: 'pm2', text: 'again', reply: '👍' },
        { from: 'pm3', to: 'pm1', text: 'sync', reply: '👍' }
      ],
      pms
    )
    expect(plan.meetings).toEqual([
      { ids: ['doc', 'pm1', 'pm2'], topic: 'roadmap', room: 'boardroom' }
    ])
    expect(plan.conversations.map((c) => c.text)).toEqual(['sync'])
  })

  it('splits a PM mixing PMs and its own agents into a boardroom and a room-B meeting', () => {
    const pms = new Set(['pm1', 'pm2', 'pm3'])
    const plan = planWorldEvents(
      [
        { from: 'pm1', to: 'pm2', text: 'exec', reply: '👍' },
        { from: 'pm1', to: 'pm3', text: 'exec', reply: '👍' },
        { from: 'pm1', to: 'a', text: 'brief', reply: '👍' },
        { from: 'pm1', to: 'b', text: 'brief', reply: '👍' }
      ],
      pms
    )
    expect(plan.meetings).toEqual([
      { ids: ['pm1', 'pm2', 'pm3'], topic: 'exec', room: 'boardroom' },
      { ids: ['pm1', 'a', 'b'], topic: 'brief', room: 'pm' }
    ])
    expect(plan.conversations).toEqual([])
    const single = planWorldEvents(
      [
        { from: 'pm1', to: 'pm2', text: 'exec', reply: '👍' },
        { from: 'pm1', to: 'pm3', text: 'exec', reply: '👍' },
        { from: 'pm1', to: 'a', text: 'ping', reply: '👍' }
      ],
      pms
    )
    expect(single.meetings.map((m) => m.room)).toEqual(['boardroom'])
    expect(single.conversations.map((c) => c.to)).toEqual(['a'])
  })

  it('keeps a single PM message as a desk visit', () => {
    const plan = planWorldEvents([{ from: 'pm', to: 'a', text: 'x', reply: '👍' }], new Set(['pm']))
    expect(plan.meetings).toEqual([])
    expect(plan.conversations).toHaveLength(1)
  })
})

describe('room watcher notices', () => {
  it('turns a room:<ref> notice to a PM into a messenger-board event, not a conversation', () => {
    const result = conversationsFromMessages(
      [
        row(9, {
          from_handle: 'room:group-1',
          to_handle: 'term_b',
          subject: 'Messenger: 2 new in Ops',
          type: 'status'
        })
      ],
      cards,
      0
    )
    expect(result.conversations).toEqual([])
    expect(result.roomNotices).toEqual([{ id: 'pb', text: '📩 Messenger: 2 new in Ops' }])
  })
})
