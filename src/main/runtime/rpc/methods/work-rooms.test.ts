import { describe, expect, it, vi } from 'vitest'
import { RpcDispatcher } from '../dispatcher'
import type { RpcRequest } from '../core'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { WORK_ROOM_METHODS } from './work-rooms'

function makeRequest(method: string, params?: unknown): RpcRequest {
  return { id: 'req-1', authToken: 'tok', method, params }
}

function dispatcherWith(
  workRooms: Record<string, unknown> | null,
  workRoomLinks: Record<string, unknown> = {},
  workRoomGrants: Record<string, unknown> | null = null
) {
  const runtime = {
    getRuntimeId: () => 'test-runtime',
    getIntakeService: () => (workRooms ? { workRooms, workRoomLinks, workRoomGrants } : null)
  } as unknown as OrcaRuntimeService
  return new RpcDispatcher({ runtime, methods: WORK_ROOM_METHODS })
}

const CALLS = [
  makeRequest('work.rooms', { groupId: 'w1' }),
  makeRequest('work.roomSearch', { groupId: 'w1', query: '인증서' }),
  makeRequest('work.roomRead', { groupId: 'w1', room: 'direct-2291', before: 10 }),
  makeRequest('work.roomLoad', { groupId: 'w1', room: 'direct-2291', days: 30 }),
  makeRequest('work.roomLoadStatus', { jobId: 'job-1' })
]

const LINK_CALLS = [
  makeRequest('work.roomLink', { groupId: 'w1', query: '샘플 결제 포털' }),
  makeRequest('work.roomLink', { groupId: 'w1', room: 'group-88123' }),
  makeRequest('work.roomLinkStatus', { jobId: 'link-1' }),
  makeRequest('work.roomUnlink', { groupId: 'w1', room: 'group-88123' }),
  makeRequest('work.roomConfig', { groupId: 'w1', room: 'group-88123', notify: 'all' })
]

const GRANT_CALLS = [
  makeRequest('work.roomGrant', {
    groupId: 'w1',
    room: 'direct-2291',
    level: 'send',
    callerPaneKey: 'tab1:pane',
    purpose: '일정 협의'
  }),
  makeRequest('work.roomRevoke', { groupId: 'w1', room: 'direct-2291', terminal: 'term_a' }),
  makeRequest('work.roomGrants', { groupId: 'w1' })
]

describe('work room grant RPC methods (36)', () => {
  it('answers not-available without the desktop intake service or its grants', async () => {
    for (const dispatcher of [dispatcherWith(null), dispatcherWith({}, {}, null)]) {
      for (const request of GRANT_CALLS) {
        expect(await dispatcher.dispatch(request)).toMatchObject({
          ok: true,
          result: { ok: false, reason: 'not-available' }
        })
      }
    }
  })

  it('routes grant, revoke and list to the grant service as given', async () => {
    const grants = {
      grant: vi.fn().mockReturnValue({ ok: true }),
      revoke: vi.fn().mockReturnValue({ ok: true }),
      list: vi.fn().mockReturnValue({ ok: true })
    }
    const dispatcher = dispatcherWith({}, {}, grants)

    for (const request of GRANT_CALLS) {
      expect(await dispatcher.dispatch(request)).toMatchObject({ ok: true, result: { ok: true } })
    }
    expect(grants.grant).toHaveBeenCalledWith(GRANT_CALLS[0].params)
    expect(grants.revoke).toHaveBeenCalledWith(GRANT_CALLS[1].params)
    expect(grants.list).toHaveBeenCalledWith({ groupId: 'w1' })
  })

  it('refuses an unknown level before the service sees it', async () => {
    const grants = { grant: vi.fn() }
    const dispatcher = dispatcherWith({}, {}, grants)

    const response = await dispatcher.dispatch(
      makeRequest('work.roomGrant', { groupId: 'w1', room: 'direct-2291', level: 'admin' })
    )

    expect(response.ok).toBe(false)
    expect(grants.grant).not.toHaveBeenCalled()
  })
})

describe('work room RPC methods', () => {
  it('answers not-available on a runtime without the desktop intake service (remote serve)', async () => {
    const dispatcher = dispatcherWith(null)

    for (const request of [...CALLS, ...LINK_CALLS]) {
      expect(await dispatcher.dispatch(request)).toMatchObject({
        ok: true,
        result: { ok: false, reason: 'not-available', errorKind: 'remote-runtime' }
      })
    }
  })

  it('routes room-link, its status, and room-unlink to the linker', async () => {
    const workRoomLinks = {
      link: vi.fn().mockReturnValue({ ok: true, job: { id: 'link-1', state: 'running' } }),
      linkStatus: vi.fn().mockReturnValue({ ok: true, job: { id: 'link-1', state: 'done' } }),
      unlink: vi.fn().mockResolvedValue({ ok: true, alreadyUnlinked: false }),
      configure: vi.fn().mockResolvedValue({ ok: true, changed: true })
    }
    const dispatcher = dispatcherWith({}, workRoomLinks)

    for (const request of LINK_CALLS) {
      expect(await dispatcher.dispatch(request)).toMatchObject({ ok: true, result: { ok: true } })
    }

    expect(workRoomLinks.link.mock.calls.map(([request]) => request)).toEqual([
      { groupId: 'w1', query: '샘플 결제 포털' },
      { groupId: 'w1', room: 'group-88123' }
    ])
    expect(workRoomLinks.linkStatus).toHaveBeenCalledWith('link-1')
    expect(workRoomLinks.unlink).toHaveBeenCalledWith({ groupId: 'w1', room: 'group-88123' })
    expect(workRoomLinks.configure).toHaveBeenCalledWith({
      groupId: 'w1',
      room: 'group-88123',
      notify: 'all'
    })
  })

  it('takes at least one setting for room-config, each in its own shape', async () => {
    const workRoomLinks = { configure: vi.fn().mockResolvedValue({ ok: true }) }
    const dispatcher = dispatcherWith({}, workRoomLinks)

    for (const request of [
      makeRequest('work.roomConfig', { groupId: 'w1', room: 'group-88123' }),
      makeRequest('work.roomConfig', { groupId: 'w1', room: 'group-88123', notify: 'loud' }),
      makeRequest('work.roomConfig', {
        groupId: 'w1',
        room: 'group-88123',
        allowDirectSend: 'on'
      }),
      makeRequest('work.roomConfig', {
        groupId: 'w1',
        room: 'group-88123',
        notifyKeywords: '배포,장애'
      }),
      makeRequest('work.roomConfig', {
        groupId: 'w1',
        room: 'group-88123',
        notifyKeywords: Array.from({ length: 11 }, (_, index) => `k${index}`)
      }),
      makeRequest('work.roomConfig', { room: 'group-88123', notify: 'all' }),
      makeRequest('work.roomConfig', { groupId: 'w1', room: '--help', notify: 'all' })
    ]) {
      expect(await dispatcher.dispatch(request)).toMatchObject({ ok: false })
    }
    expect(workRoomLinks.configure).not.toHaveBeenCalled()

    await dispatcher.dispatch(
      makeRequest('work.roomConfig', { groupId: 'w1', room: 'group-88123', notifyKeywords: [] })
    )
    expect(workRoomLinks.configure).toHaveBeenCalledWith({
      groupId: 'w1',
      room: 'group-88123',
      notifyKeywords: []
    })
  })

  it('takes exactly one of room or query for room-link', async () => {
    const workRoomLinks = { link: vi.fn(), unlink: vi.fn() }
    const dispatcher = dispatcherWith({}, workRoomLinks)

    for (const request of [
      makeRequest('work.roomLink', { groupId: 'w1' }),
      makeRequest('work.roomLink', { groupId: 'w1', room: 'group-88123', query: 'TF' }),
      makeRequest('work.roomLink', { groupId: 'w1', query: '   ' }),
      makeRequest('work.roomLink', { groupId: 'w1', room: '--help' }),
      makeRequest('work.roomUnlink', { groupId: 'w1' }),
      makeRequest('work.roomUnlink', { groupId: 'w1', room: 'bad ref' })
    ]) {
      expect(await dispatcher.dispatch(request)).toMatchObject({ ok: false })
    }
    expect(workRoomLinks.link).not.toHaveBeenCalled()
    expect(workRoomLinks.unlink).not.toHaveBeenCalled()
  })

  it('routes each method to the Work room service, mapping the read mode', async () => {
    const workRooms = {
      rooms: vi.fn().mockReturnValue({ ok: true, rooms: [] }),
      search: vi.fn().mockResolvedValue({ ok: true, hits: [] }),
      read: vi.fn().mockResolvedValue({ ok: true, messages: [] }),
      load: vi.fn().mockReturnValue({ ok: true, alreadyRunning: false }),
      loadStatus: vi.fn().mockReturnValue({ ok: true })
    }
    const dispatcher = dispatcherWith(workRooms)

    for (const request of CALLS) {
      expect(await dispatcher.dispatch(request)).toMatchObject({ ok: true, result: { ok: true } })
    }
    await dispatcher.dispatch(
      makeRequest('work.roomRead', {
        groupId: 'w1',
        room: 'group-88123',
        around: 88201,
        context: 3
      })
    )
    await dispatcher.dispatch(
      makeRequest('work.roomRead', {
        groupId: 'w1',
        room: 'group-88123',
        before: '1000000000000000002'
      })
    )
    await dispatcher.dispatch(
      makeRequest('work.roomRead', {
        groupId: 'w1',
        room: 'group-88123',
        since: '2026-10-01',
        until: '2026-10-03',
        limit: 20
      })
    )

    expect(workRooms.rooms).toHaveBeenCalledWith('w1')
    expect(workRooms.search).toHaveBeenCalledWith({ groupId: 'w1', query: '인증서' })
    expect(workRooms.read.mock.calls.map(([request]) => request)).toEqual([
      { groupId: 'w1', room: 'direct-2291', mode: { before: '10', limit: undefined } },
      { groupId: 'w1', room: 'group-88123', mode: { around: '88201', context: 3 } },
      {
        groupId: 'w1',
        room: 'group-88123',
        mode: { before: '1000000000000000002', limit: undefined }
      },
      {
        groupId: 'w1',
        room: 'group-88123',
        mode: { since: '2026-10-01', until: '2026-10-03', limit: 20 }
      }
    ])
    expect(workRooms.load).toHaveBeenCalledWith({ groupId: 'w1', room: 'direct-2291', days: 30 })
    expect(workRooms.loadStatus).toHaveBeenCalledWith('job-1')
  })

  it('rejects malformed arguments before the service sees them', async () => {
    const workRooms = { search: vi.fn(), read: vi.fn(), load: vi.fn() }
    const dispatcher = dispatcherWith(workRooms)

    const rejected = [
      makeRequest('work.roomSearch', { groupId: 'w1', query: '   ' }),
      makeRequest('work.roomSearch', { groupId: 'w1', query: 'x', room: '--help' }),
      makeRequest('work.roomSearch', { groupId: 'w1', query: 'x', since: '10/01' }),
      makeRequest('work.roomSearch', {
        groupId: 'w1',
        query: 'x',
        since: '2026-10-05',
        until: '2026-10-01'
      }),
      makeRequest('work.roomRead', { groupId: 'w1', room: 'direct-1' }),
      makeRequest('work.roomRead', {
        groupId: 'w1',
        room: 'direct-1',
        around: 5,
        since: '2026-10-01'
      }),
      makeRequest('work.roomRead', { groupId: 'w1', room: 'direct-1', around: 5, limit: 10 }),
      makeRequest('work.roomRead', { groupId: 'w1', room: 'direct-1', before: 5, context: 2 }),
      makeRequest('work.roomRead', { groupId: 'w1', room: 'direct-1', around: 0 }),
      makeRequest('work.roomRead', { groupId: 'w1', room: 'direct-1', around: '5x' }),
      // Already rounded by the caller: reading the neighbour instead would go unnoticed.
      makeRequest('work.roomRead', {
        groupId: 'w1',
        room: 'direct-1',
        around: Number('1000000000000000002')
      }),
      makeRequest('work.roomLoad', { groupId: 'w1', room: 'direct-1', days: 0 }),
      makeRequest('work.roomLoad', { groupId: 'w1', room: 'direct-1', days: 3651 })
    ]
    for (const request of rejected) {
      expect(await dispatcher.dispatch(request)).toMatchObject({ ok: false })
    }
    expect(workRooms.search).not.toHaveBeenCalled()
    expect(workRooms.read).not.toHaveBeenCalled()
    expect(workRooms.load).not.toHaveBeenCalled()
  })
})
