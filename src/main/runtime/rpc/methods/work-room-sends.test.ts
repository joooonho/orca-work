import { describe, expect, it, vi } from 'vitest'
import { RpcDispatcher } from '../dispatcher'
import type { RpcRequest } from '../core'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { ALL_RPC_METHODS } from './index'
import { WORK_ROOM_SEND_METHODS } from './work-room-sends'

function makeRequest(method: string, params?: unknown): RpcRequest {
  return { id: 'req-1', authToken: 'tok', method, params }
}

function dispatcherWith(workRoomSends: Record<string, unknown> | null) {
  const runtime = {
    getRuntimeId: () => 'test-runtime',
    getIntakeService: () => (workRoomSends ? { workRoomSends } : null)
  } as unknown as OrcaRuntimeService
  return new RpcDispatcher({ runtime, methods: WORK_ROOM_SEND_METHODS })
}

const CALLS = [
  makeRequest('work.roomSend', { groupId: 'w1', room: 'group-88123', text: '확인했습니다' }),
  makeRequest('work.roomSendStatus', { sendId: 'send-1' }),
  makeRequest('work.roomSends', { groupId: 'w1' })
]

describe('work room send RPC methods', () => {
  it('answers not-available on a runtime without the desktop intake service (remote serve)', async () => {
    const dispatcher = dispatcherWith(null)

    for (const request of CALLS) {
      expect(await dispatcher.dispatch(request)).toMatchObject({
        ok: true,
        result: { ok: false, reason: 'not-available', errorKind: 'remote-runtime' }
      })
    }
  })

  it('routes send, status, and the list to the send service; review defaults to false', async () => {
    const sends = {
      send: vi.fn().mockResolvedValue({ ok: true, send: { id: 'send-1' } }),
      status: vi.fn().mockReturnValue({ ok: true, send: { id: 'send-1' } }),
      list: vi.fn().mockReturnValue({ ok: true, pending: [], recent: [] })
    }
    const dispatcher = dispatcherWith(sends)

    for (const request of CALLS) {
      expect(await dispatcher.dispatch(request)).toMatchObject({ ok: true, result: { ok: true } })
    }
    await dispatcher.dispatch(
      makeRequest('work.roomSends', { groupId: 'w1', room: 'direct-2291', limit: 50 })
    )

    expect(sends.send).toHaveBeenCalledWith({
      groupId: 'w1',
      room: 'group-88123',
      text: '확인했습니다',
      review: false
    })
    expect(sends.status).toHaveBeenCalledWith('send-1')
    expect(sends.list).toHaveBeenLastCalledWith({ groupId: 'w1', room: 'direct-2291', limit: 50 })
  })

  it.each([
    ['an empty text', { text: '' }],
    ['a blank text', { text: ' \n\t ' }],
    ['a text with NUL', { text: 'a\0b' }],
    ['a text over the stored cap', { text: 'x'.repeat(20_001) }],
    ['a dash-led room', { room: '--help' }],
    ['a missing room', { room: undefined }],
    ['a non-boolean review', { review: 'yes' }]
  ])('refuses %s before reaching the service', async (_name, overrides) => {
    const sends = { send: vi.fn() }
    const dispatcher = dispatcherWith(sends)

    const response = await dispatcher.dispatch(
      makeRequest('work.roomSend', {
        groupId: 'w1',
        room: 'group-88123',
        text: '확인했습니다',
        ...overrides
      })
    )

    expect('error' in response).toBe(true)
    expect(sends.send).not.toHaveBeenCalled()
  })

  it('refuses a list limit over 200', async () => {
    const sends = { list: vi.fn() }

    const response = await dispatcherWith(sends).dispatch(
      makeRequest('work.roomSends', { groupId: 'w1', limit: 201 })
    )

    expect('error' in response).toBe(true)
    expect(sends.list).not.toHaveBeenCalled()
  })
})

describe('the runtime RPC surface', () => {
  // Why: a PM that could send its own draft or turn direct sending on would make review meaningless.
  it('has no way to send or discard a review draft, or to change direct sending', () => {
    const names = ALL_RPC_METHODS.map((method) => method.name)

    expect(names.filter((name) => name.startsWith('work.roomSend')).sort()).toEqual([
      'work.roomSend',
      'work.roomSendStatus',
      'work.roomSends'
    ])
    expect(
      names.filter(
        (name) => name.startsWith('work.') && /approve|discard|directsend|allowdirect/i.test(name)
      )
    ).toEqual([])
  })
})
