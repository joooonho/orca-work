import { describe, expect, it } from 'vitest'
import {
  appendWorkRoomSendRecord,
  normalizeWorkRoomSendRecord,
  normalizeWorkRoomSends,
  pruneWorkRoomSends,
  updateWorkRoomSendRecord
} from './work-room-send-records'
import {
  WORK_ROOM_SENDS_KEPT_PER_WORK,
  type WorkRoomSendRecord,
  type WorkRoomSendState
} from './work-room-send-types'

function record(overrides: Partial<WorkRoomSendRecord> = {}): WorkRoomSendRecord {
  return {
    id: 'send-1',
    workId: 'work-1',
    room: { ref: 'group-88123', label: '샘플 결제 포털 TF', kind: 'group' },
    mode: 'review',
    reviewReason: 'requested',
    state: 'pending-review',
    text: '배포는 18시입니다.',
    editedText: null,
    sentText: '배포는 18시입니다.\n\n[AI 작성]',
    cmid: 1_792_030_000_000,
    createdAt: 100,
    decidedAt: null,
    attemptedAt: null,
    sentAt: null,
    portal: null,
    error: null,
    ...overrides
  }
}

const WORKS = new Set(['work-1', 'work-2'])

describe('normalizeWorkRoomSendRecord', () => {
  it('keeps a well-formed record and drops keys it does not know', () => {
    const sent = record({
      state: 'sent',
      portal: {
        status: 200,
        code: '200',
        messageId: '99887766',
        body: { code: '200' },
        bodyTruncated: false
      }
    })

    expect(
      normalizeWorkRoomSendRecord({
        ...sent,
        extra: 'x',
        room: { ...sent.room, fetchKey: 'room:5678' },
        portal: { ...sent.portal, secret: 1 },
        error: null
      })
    ).toEqual(sent)
  })

  it('reads a messageId saved as a number before portal 4.0', () => {
    const portal = { status: 200, code: '200', messageId: 99887766, body: null }

    expect(normalizeWorkRoomSendRecord({ ...record(), portal })?.portal?.messageId).toBe('99887766')
  })

  it('keeps who asked for the send, and loses only a malformed sender (36)', () => {
    const sentBy = { paneKey: 'tab1:pane', handle: 'term_a', grantId: 'grant-1' }

    expect(normalizeWorkRoomSendRecord(record({ sentBy }))).toEqual(record({ sentBy }))
    expect(normalizeWorkRoomSendRecord({ ...record(), sentBy: { handle: 'x' } })).toEqual(record())
    expect(normalizeWorkRoomSendRecord(record())).not.toHaveProperty('sentBy')
  })

  it('keeps a cut portal body as the string the connector gave', () => {
    const blocked = record({
      state: 'failed',
      portal: { status: 403, code: null, messageId: null, body: '<html>…', bodyTruncated: true },
      error: { kind: 'blocked', message: 'WAF', delivered: 'no' }
    })

    expect(normalizeWorkRoomSendRecord(blocked)).toEqual(blocked)
    expect(
      normalizeWorkRoomSendRecord({ ...blocked, portal: { status: 403, body: 'x' } })?.portal
    ).toEqual({ status: 403, code: null, messageId: null, body: 'x', bodyTruncated: false })
  })

  it('keeps an error with its delivery and limit', () => {
    const failed = record({
      state: 'failed',
      error: { kind: 'too-long', message: '길다', delivered: 'no', limit: 4000 }
    })

    expect(normalizeWorkRoomSendRecord({ ...failed, error: { ...failed.error, x: 1 } })).toEqual(
      failed
    )
  })

  it.each([
    ['a missing id', { id: '' }],
    ['an unknown state', { state: 'queued' }],
    ['an unknown mode', { mode: 'auto' }],
    ['a dash-led room ref', { room: { ref: '--help', label: 'x', kind: 'group' } }],
    ['a mailbox room', { room: { ref: 'mail-1', label: 'x', kind: 'mailbox' } }],
    ['a non-string text', { text: 3 }],
    ['a fractional cmid', { cmid: 1.5 }],
    ['an error without delivery', { error: { kind: 'network', message: 'x' } }],
    ['a portal without status', { portal: { code: '200' } }],
    ['an unknown review reason', { reviewReason: 'because' }]
  ])('drops a record with %s', (_name, overrides) => {
    expect(normalizeWorkRoomSendRecord({ ...record(), ...overrides })).toBeUndefined()
  })
})

describe('normalizeWorkRoomSends', () => {
  it('drops duplicates, malformed rows, and records of Works that no longer exist', () => {
    const kept = record()
    const value = [
      kept,
      { ...kept, text: 'again' },
      'junk',
      record({ id: 'send-2', workId: 'gone' })
    ]

    expect(normalizeWorkRoomSends(value, WORKS)).toEqual([kept])
    expect(normalizeWorkRoomSends({ not: 'a list' }, WORKS)).toEqual([])
  })

  it('settles a send cut off by a quit: unknown once it reached the connector, failed before', () => {
    const reached = record({ id: 'a', mode: 'direct', state: 'sending', attemptedAt: 120 })
    const queued = record({ id: 'b', mode: 'direct', state: 'sending', attemptedAt: null })

    const [first, second] = normalizeWorkRoomSends([reached, queued], WORKS)

    expect(first).toMatchObject({
      state: 'unknown',
      error: { kind: 'interrupted', delivered: 'unknown' }
    })
    expect(second).toMatchObject({
      state: 'failed',
      error: { kind: 'interrupted', delivered: 'no' }
    })
  })
})

describe('pruneWorkRoomSends', () => {
  it('keeps each Work newest finished records and every pending draft', () => {
    const finished = Array.from({ length: WORK_ROOM_SENDS_KEPT_PER_WORK + 5 }, (_, index) =>
      record({ id: `sent-${index}`, state: 'sent', createdAt: 1000 + index })
    )
    const oldDraft = record({ id: 'draft', createdAt: 1 })
    const inFlight = record({ id: 'flight', state: 'sending', mode: 'direct', createdAt: 2 })
    const otherWork = record({ id: 'other', workId: 'work-2', state: 'failed', createdAt: 0 })

    const pruned = pruneWorkRoomSends([oldDraft, inFlight, otherWork, ...finished])

    const ids = pruned.map((entry) => entry.id)
    expect(ids).toContain('draft')
    expect(ids).toContain('flight')
    expect(ids).toContain('other')
    expect(ids).not.toContain('sent-0')
    expect(ids).not.toContain('sent-4')
    expect(ids).toContain('sent-5')
    expect(pruned.filter((entry) => entry.state === 'sent')).toHaveLength(
      WORK_ROOM_SENDS_KEPT_PER_WORK
    )
  })
})

describe('appendWorkRoomSendRecord', () => {
  it('stores a new record normalized and refuses a malformed one', () => {
    const stray = { ...record(), stray: 'x' } as WorkRoomSendRecord

    expect(appendWorkRoomSendRecord([], stray)).toEqual([record()])
    expect(() => appendWorkRoomSendRecord([], record({ cmid: 1.5 }))).toThrow(
      'work_room_send_invalid'
    )
  })
})

describe('updateWorkRoomSendRecord', () => {
  it('moves a draft forward and reports the state it left', () => {
    const update = updateWorkRoomSendRecord([record()], 'send-1', 'pending-review', {
      state: 'sending',
      decidedAt: 5
    })

    expect(update?.previousState).toBe('pending-review')
    expect(update?.record).toMatchObject({ state: 'sending', decidedAt: 5 })
    expect(update?.records).toEqual([update?.record])
  })

  it('refuses a stale expectation, so a draft taken by another call is not taken twice', () => {
    const taken = [record({ state: 'sending' })]

    expect(
      updateWorkRoomSendRecord(taken, 'send-1', 'pending-review', { state: 'sending' })
    ).toBeNull()
    expect(updateWorkRoomSendRecord(taken, 'missing', 'sending', { state: 'sent' })).toBeNull()
  })

  it.each<[WorkRoomSendState, WorkRoomSendState]>([
    ['sent', 'sending'],
    ['failed', 'sending'],
    ['unknown', 'sent'],
    ['discarded', 'pending-review'],
    ['sending', 'pending-review'],
    ['pending-review', 'sent']
  ])('never moves %s to %s', (from, to) => {
    expect(
      updateWorkRoomSendRecord([record({ state: from })], 'send-1', from, { state: to })
    ).toBeNull()
  })

  it('drops keys a change brings that a record does not have', () => {
    const update = updateWorkRoomSendRecord([record()], 'send-1', 'pending-review', {
      state: 'discarded',
      stray: 'x'
    } as never)

    expect(update?.record).not.toHaveProperty('stray')
  })

  it('updates fields without a state change, e.g. the attempt time of a running send', () => {
    const update = updateWorkRoomSendRecord([record({ state: 'sending' })], 'send-1', 'sending', {
      attemptedAt: 9
    })

    expect(update?.record).toMatchObject({ state: 'sending', attemptedAt: 9 })
  })
})
