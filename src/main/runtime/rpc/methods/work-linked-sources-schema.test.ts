import { describe, expect, it, vi } from 'vitest'
import { RpcDispatcher } from '../dispatcher'
import type { RpcRequest } from '../core'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { REPO_METHODS } from './repo'

function makeRequest(params: unknown): RpcRequest {
  return { id: 'req-1', authToken: 'tok', method: 'projectGroup.update', params }
}

const ROOM = {
  connectorId: 'portal-connector',
  source: 'messenger',
  kind: 'group',
  ref: 'group-88123',
  label: '샘플 결제 포털 TF',
  fetchKey: 'room:5678',
  linkedAt: 1
}

function makeDispatcher(stored: unknown[] = []) {
  const runtime = {
    getRuntimeId: () => 'test-runtime',
    listProjectGroups: () => [{ id: 'work-1', linkedSources: stored }],
    updateProjectGroup: vi.fn().mockResolvedValue({ id: 'work-1' })
  } as unknown as OrcaRuntimeService
  return { runtime, dispatcher: new RpcDispatcher({ runtime, methods: REPO_METHODS }) }
}

describe('linkedSources on projectGroup.update', () => {
  it('passes rows through, filling allowDirectSend and stripping unknown keys', async () => {
    const { runtime, dispatcher } = makeDispatcher()

    await dispatcher.dispatch(
      makeRequest({ groupId: 'work-1', updates: { linkedSources: [{ ...ROOM, extra: 'x' }] } })
    )

    expect(runtime.updateProjectGroup).toHaveBeenCalledWith('work-1', {
      linkedSources: [{ ...ROOM, allowDirectSend: false }]
    })
  })

  it('never lets an RPC caller turn direct sending on, and keeps what the user set', async () => {
    const GROUP = { ...ROOM, kind: 'direct', ref: 'direct-2291', fetchKey: 'buddy:1234' }
    const { runtime, dispatcher } = makeDispatcher([
      { ...ROOM, allowDirectSend: false },
      { ...GROUP, allowDirectSend: true }
    ])

    await dispatcher.dispatch(
      makeRequest({
        groupId: 'work-1',
        updates: {
          name: '이름',
          linkedSources: [
            { ...ROOM, allowDirectSend: true },
            { ...GROUP, allowDirectSend: false },
            { ...ROOM, ref: 'group-1', fetchKey: 'room:1', allowDirectSend: true }
          ]
        }
      })
    )

    expect(runtime.updateProjectGroup).toHaveBeenCalledWith('work-1', {
      name: '이름',
      linkedSources: [
        { ...ROOM, allowDirectSend: false },
        { ...GROUP, allowDirectSend: true },
        { ...ROOM, ref: 'group-1', fetchKey: 'room:1', allowDirectSend: false }
      ]
    })
  })

  it('passes an empty list through so a client can unlink every room', async () => {
    const { runtime, dispatcher } = makeDispatcher()

    await dispatcher.dispatch(makeRequest({ groupId: 'work-1', updates: { linkedSources: [] } }))

    expect(runtime.updateProjectGroup).toHaveBeenCalledWith('work-1', { linkedSources: [] })
  })

  it.each([
    ['a dash-led ref', { ref: '--help' }],
    ['a fetchKey with whitespace', { fetchKey: 'room 5678' }],
    ['the mailbox kind', { kind: 'mailbox' }],
    ['a missing linkedAt', { linkedAt: undefined }],
    ['a blank connectorId', { connectorId: ' ' }]
  ])('rejects the whole update for %s', async (_name, overrides) => {
    const { runtime, dispatcher } = makeDispatcher()

    const response = await dispatcher.dispatch(
      makeRequest({
        groupId: 'work-1',
        updates: { name: '이름', linkedSources: [{ ...ROOM, ...overrides }] }
      })
    )

    expect('error' in response).toBe(true)
    expect(runtime.updateProjectGroup).not.toHaveBeenCalled()
  })
})
