// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { IntakeSourceView } from '../../../../shared/intake-hub-types'
import type { WorkLinkedSource } from '../../../../shared/work-linked-sources'
import {
  isLinkedSourcesFull,
  linkRoom,
  linkableRoomOf,
  linkableRooms,
  unlinkRoom
} from '../../../../shared/work-room-links'
import {
  filterLinkableRooms,
  newlyLinkedRooms,
  prefetchLinkedRooms,
  rebaseRoomNotices
} from './work-messenger-rooms'

function sourceView(overrides: Partial<IntakeSourceView>): IntakeSourceView {
  return {
    ref: 'group-88123',
    label: ' 샘플 결제 포털 TF ',
    kind: 'group',
    source: 'messenger',
    hasNew: false,
    fetchKey: 'room:5678',
    latest: null,
    counts: { pending: 0, registered: 0, excluded: 0 },
    ...overrides
  }
}

function linked(ref: string, extra: Partial<WorkLinkedSource> = {}): WorkLinkedSource {
  return {
    connectorId: 'portal-connector',
    source: 'messenger',
    kind: 'direct',
    ref,
    label: ref,
    fetchKey: `buddy:${ref}`,
    allowDirectSend: false,
    linkedAt: 1,
    ...extra
  }
}

describe('linkable rooms', () => {
  it('keeps messenger rooms and drops what the Work update boundary would refuse', () => {
    const rooms = linkableRooms([
      sourceView({}),
      sourceView({ ref: 'mailbox', kind: 'mailbox', source: 'mail', fetchKey: null }),
      sourceView({ ref: 'direct-1', kind: 'direct', fetchKey: undefined }),
      sourceView({ ref: '--help', kind: 'direct', fetchKey: 'buddy:1' }),
      sourceView({ ref: 'notice-1', kind: 'notice', fetchKey: 'bad key' })
    ])

    expect(rooms).toEqual([
      {
        source: 'messenger',
        kind: 'group',
        ref: 'group-88123',
        label: '샘플 결제 포털 TF',
        fetchKey: 'room:5678'
      }
    ])
    expect(linkableRoomOf(sourceView({ kind: 'mailbox' }))).toBeNull()
  })

  it('filters by name or ref, ignoring case', () => {
    const rooms = linkableRooms([
      sourceView({}),
      sourceView({ ref: 'direct-2291', kind: 'direct', label: 'Park', fetchKey: 'buddy:1' })
    ])
    expect(filterLinkableRooms(rooms, '포털').map((room) => room.ref)).toEqual(['group-88123'])
    expect(filterLinkableRooms(rooms, 'PARK').map((room) => room.ref)).toEqual(['direct-2291'])
    expect(filterLinkableRooms(rooms, 'DIRECT-22').map((room) => room.ref)).toEqual(['direct-2291'])
    expect(filterLinkableRooms(rooms, '  ')).toHaveLength(2)
  })
})

describe('linking', () => {
  const room = linkableRoomOf(sourceView({}))!

  it('adds a room with the connector, a link time, and direct send off', () => {
    expect(linkRoom([], room, 'portal-connector', 1234)).toEqual([
      {
        connectorId: 'portal-connector',
        source: 'messenger',
        kind: 'group',
        ref: 'group-88123',
        label: '샘플 결제 포털 TF',
        fetchKey: 'room:5678',
        allowDirectSend: false,
        linkedAt: 1234
      }
    ])
  })

  it('never links a room twice, nor a 31st room', () => {
    const once = linkRoom([], room, 'portal-connector', 1)
    expect(linkRoom(once, room, 'portal-connector', 2)).toEqual(once)
    // Why: the same ref through another connector is another room.
    expect(linkRoom(once, room, 'other-connector', 2)).toHaveLength(2)

    const thirty = Array.from({ length: 30 }, (_, index) => linked(`direct-${index}`))
    expect(isLinkedSourcesFull(thirty)).toBe(true)
    expect(linkRoom(thirty, room, 'portal-connector', 2)).toEqual(thirty)
    expect(isLinkedSourcesFull(thirty.slice(1))).toBe(false)
  })

  it('unlinks by connector, source, and ref', () => {
    const rooms = [linked('direct-1'), linked('direct-2')]
    expect(unlinkRoom(rooms, rooms[0]).map((entry) => entry.ref)).toEqual(['direct-2'])
    expect(unlinkRoom(rooms, { ...rooms[0], connectorId: 'other' })).toEqual(rooms)
  })

  it('names the rooms a save adds, ignoring a relink of the same room', () => {
    const before = [linked('direct-1')]
    const after = [linked('direct-1', { linkedAt: 9 }), linked('direct-2')]
    expect(newlyLinkedRooms(before, after).map((entry) => entry.ref)).toEqual(['direct-2'])
    expect(newlyLinkedRooms(after, before)).toEqual([])
  })
})

describe('prefetchLinkedRooms', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('starts a 14-day load per room without waiting, and only warns when it cannot', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const loadWorkRoom = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, job: { id: 'job-1' }, alreadyRunning: false })
      .mockResolvedValueOnce({ ok: false, reason: 'not-available', message: 'remote' })
      .mockRejectedValueOnce(new Error('ipc gone'))
    Object.assign(window, { api: { intake: { loadWorkRoom } } })

    const returned: unknown = prefetchLinkedRooms('w1', [
      { ref: 'group-88123' },
      { ref: 'direct-2291' },
      { ref: 'direct-1' }
    ])

    expect(returned).toBeUndefined()
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(2))
    expect(loadWorkRoom.mock.calls).toEqual([
      [{ groupId: 'w1', room: 'group-88123', days: 14 }],
      [{ groupId: 'w1', room: 'direct-2291', days: 14 }],
      [{ groupId: 'w1', room: 'direct-1', days: 14 }]
    ])
  })
})

describe('rebaseRoomNotices', () => {
  const room = (ref: string, overrides: Partial<WorkLinkedSource> = {}): WorkLinkedSource => ({
    connectorId: 'portal-connector',
    source: 'messenger',
    kind: 'group',
    ref,
    label: ref,
    fetchKey: `k-${ref}`,
    allowDirectSend: false,
    linkedAt: 1,
    ...overrides
  })

  it('takes notice settings changed in the store since the pane opened', () => {
    const base = [room('a'), room('b')]
    const stored = [room('a', { notify: 'all' }), room('b', { notifyKeywords: ['배포'] })]
    const draft = [room('a'), room('b')]

    expect(rebaseRoomNotices(draft, base, stored)).toEqual(stored)
  })

  it("keeps the user's own edit in the pane and leaves an untouched draft as is", () => {
    const base = [room('a')]
    const stored = [room('a', { notify: 'all' })]
    const edited = [room('a', { notify: 'off' })]

    expect(rebaseRoomNotices(edited, base, stored)).toBe(edited)
    const same = [room('a')]
    expect(rebaseRoomNotices(same, base, base)).toBe(same)
  })

  it('clears keywords and the mode the store cleared', () => {
    const base = [room('a', { notify: 'all', notifyKeywords: ['배포'] })]
    const draft = [room('a', { notify: 'all', notifyKeywords: ['배포'] })]

    expect(rebaseRoomNotices(draft, base, [room('a')])).toEqual([room('a')])
  })
})
