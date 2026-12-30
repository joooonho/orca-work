import { describe, expect, it, vi } from 'vitest'
import { RpcDispatcher } from '../dispatcher'
import type { RpcRequest } from '../core'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { REPO_METHODS } from './repo'
import { SCHEDULE_ITEM_METHODS } from './schedule-item'

function makeRequest(method: string, params?: unknown): RpcRequest {
  return { id: 'req-1', authToken: 'tok', method, params }
}

const FULL_PROVENANCE = {
  kind: 'created-by-intake',
  connectorId: 'portal-connector',
  roundId: 'round-1',
  candidateId: 'messenger:direct-2291:88213',
  createdAt: 1,
  origins: [],
  writtenFiles: ['/etc/passwd'],
  createdFolders: ['/Users']
}

// Why: a client may only turn off the [new] marker; the files and folders a revert deletes stay main-only.
describe('intake fields on the RPC update schemas', () => {
  it('passes intakeSeenAt through projectGroup.update and strips a full provenance', async () => {
    const runtime = {
      getRuntimeId: () => 'test-runtime',
      updateProjectGroup: vi.fn().mockResolvedValue({ id: 'work-1' })
    } as unknown as OrcaRuntimeService
    const dispatcher = new RpcDispatcher({ runtime, methods: REPO_METHODS })

    await dispatcher.dispatch(
      makeRequest('projectGroup.update', {
        groupId: 'work-1',
        updates: { intakeSeenAt: 5, intakeProvenance: FULL_PROVENANCE }
      })
    )

    expect(runtime.updateProjectGroup).toHaveBeenCalledWith('work-1', { intakeSeenAt: 5 })
  })

  it('passes intakeSeenAt through scheduleItem.update and strips a full provenance', async () => {
    const runtime = {
      getRuntimeId: () => 'test-runtime',
      updateScheduleItem: vi.fn().mockResolvedValue({ id: 'item-1' })
    } as unknown as OrcaRuntimeService
    const dispatcher = new RpcDispatcher({ runtime, methods: SCHEDULE_ITEM_METHODS })

    await dispatcher.dispatch(
      makeRequest('scheduleItem.update', {
        scheduleItemId: 'item-1',
        updates: { intakeSeenAt: 5, intakeProvenance: FULL_PROVENANCE }
      })
    )

    expect(runtime.updateScheduleItem).toHaveBeenCalledWith('item-1', { intakeSeenAt: 5 })
  })

  it('rejects a non-numeric intakeSeenAt', async () => {
    const runtime = {
      getRuntimeId: () => 'test-runtime',
      updateProjectGroup: vi.fn()
    } as unknown as OrcaRuntimeService
    const dispatcher = new RpcDispatcher({ runtime, methods: REPO_METHODS })

    const response = await dispatcher.dispatch(
      makeRequest('projectGroup.update', { groupId: 'work-1', updates: { intakeSeenAt: 'now' } })
    )

    expect('error' in response).toBe(true)
    expect(runtime.updateProjectGroup).not.toHaveBeenCalled()
  })

  it('does not let a runtime client create an intake Work', async () => {
    const runtime = {
      getRuntimeId: () => 'test-runtime',
      createProjectGroup: vi.fn()
    } as unknown as OrcaRuntimeService
    const dispatcher = new RpcDispatcher({ runtime, methods: REPO_METHODS })

    const response = await dispatcher.dispatch(
      makeRequest('projectGroup.create', { name: '교체', createdFrom: 'intake' })
    )

    expect('error' in response).toBe(true)
    expect(runtime.createProjectGroup).not.toHaveBeenCalled()
  })
})
