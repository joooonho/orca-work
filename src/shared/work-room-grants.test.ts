import { describe, expect, it } from 'vitest'
import {
  WORK_ROOM_GRANTS_KEPT_PER_WORK,
  activeGrantsForRoom,
  normalizeWorkRoomGrants,
  retainGrantsOfLinkedRooms,
  upsertWorkRoomGrant,
  type WorkRoomGrant,
  type WorkRoomGrantRequest
} from './work-room-grants'

const receiver = (paneKey: string) => ({
  paneKey,
  handle: `term_${paneKey}`,
  agentSessionId: null,
  worktreeId: 'folder:f1'
})

function request(overrides: Partial<WorkRoomGrantRequest> = {}): WorkRoomGrantRequest {
  return {
    workId: 'w1',
    connectorId: 'portal-connector',
    roomRef: 'group-1',
    receiver: receiver('tab:a'),
    level: 'read',
    origin: 'grant',
    purpose: null,
    expiresAt: null,
    ...overrides
  }
}

let next = 0
const ids = (now = 1_000) => ({ createId: () => `g${++next}`, now })

describe('upsertWorkRoomGrant', () => {
  it('adds one grant per room and pane', () => {
    const first = upsertWorkRoomGrant([], request(), ids())
    const second = upsertWorkRoomGrant(
      first.grants,
      request({ receiver: receiver('tab:b') }),
      ids()
    )
    expect(second.grants).toHaveLength(2)
    expect(second.previous).toBeNull()
  })

  it('lets an explicit grant replace the level, keeping id and purpose', () => {
    const first = upsertWorkRoomGrant([], request({ level: 'send', purpose: '견적 협의' }), ids())
    const second = upsertWorkRoomGrant(first.grants, request({ level: 'read' }), ids(2_000))
    expect(second.grants).toHaveLength(1)
    expect(second.grant).toMatchObject({ id: first.grant.id, level: 'read', purpose: '견적 협의' })
    expect(second.previous?.level).toBe('send')
  })

  it('never lets a link lower a grant the user gave', () => {
    const first = upsertWorkRoomGrant([], request({ level: 'send' }), ids())
    const linked = upsertWorkRoomGrant(
      first.grants,
      request({ origin: 'link', level: 'read' }),
      ids()
    )
    expect(linked.grant).toMatchObject({ level: 'send', origin: 'grant' })
  })

  it('replaces an expired grant on the same pane instead of reviving it', () => {
    const first = upsertWorkRoomGrant([], request({ expiresAt: 1_500 }), ids())
    const second = upsertWorkRoomGrant(first.grants, request({ level: 'send' }), ids(2_000))
    expect(second.grants).toHaveLength(1)
    expect(second.grant.id).not.toBe(first.grant.id)
    expect(second.previous).toBeNull()
  })
})

describe('activeGrantsForRoom', () => {
  it('skips other rooms, other Works and expired grants', () => {
    const grants = [
      upsertWorkRoomGrant([], request(), ids()).grant,
      upsertWorkRoomGrant([], request({ workId: 'w2' }), ids()).grant,
      upsertWorkRoomGrant([], request({ roomRef: 'group-2' }), ids()).grant,
      upsertWorkRoomGrant([], request({ expiresAt: 500 }), ids()).grant
    ]
    const room = { workId: 'w1', connectorId: 'portal-connector', roomRef: 'group-1' }
    expect(activeGrantsForRoom(grants, room, 1_000)).toEqual([grants[0]])
  })
})

describe('normalizeWorkRoomGrants', () => {
  it('drops malformed, duplicate, expired and orphaned rows', () => {
    const good = upsertWorkRoomGrant([], request(), ids()).grant
    const rows: unknown[] = [
      good,
      good,
      { ...good, id: 'x1', workId: 'gone' },
      { ...good, id: 'x2', expiresAt: 10 },
      { ...good, id: 'x3', level: 'admin' },
      { ...good, id: 'x4', roomRef: '-rf' },
      { ...good, id: 'x5', receiver: { paneKey: '' } },
      'junk'
    ]
    expect(normalizeWorkRoomGrants(rows, new Set(['w1']), 100)).toEqual([good])
  })

  it('keeps only the newest grants of a Work past the cap', () => {
    const rows: WorkRoomGrant[] = Array.from(
      { length: WORK_ROOM_GRANTS_KEPT_PER_WORK + 5 },
      (_, i) => ({
        ...upsertWorkRoomGrant([], request({ receiver: receiver(`tab:${i}`) }), ids(i)).grant,
        id: `cap${i}`,
        createdAt: i
      })
    )
    const kept = normalizeWorkRoomGrants(rows, new Set(['w1']), 0)
    expect(kept).toHaveLength(WORK_ROOM_GRANTS_KEPT_PER_WORK)
    expect(kept.some((grant) => grant.id === 'cap0')).toBe(false)
  })

  it('reads a missing key as no grants', () => {
    expect(normalizeWorkRoomGrants(undefined, new Set(['w1']), 0)).toEqual([])
  })
})

describe('retainGrantsOfLinkedRooms', () => {
  it('ends grants of a room the Work no longer links', () => {
    const kept = upsertWorkRoomGrant([], request(), ids()).grant
    const dropped = upsertWorkRoomGrant([], request({ roomRef: 'group-2' }), ids()).grant
    const other = upsertWorkRoomGrant(
      [],
      request({ workId: 'w2', roomRef: 'group-2' }),
      ids()
    ).grant
    expect(
      retainGrantsOfLinkedRooms([kept, dropped, other], 'w1', [
        { connectorId: 'portal-connector', ref: 'group-1' }
      ])
    ).toEqual([kept, other])
  })
})
