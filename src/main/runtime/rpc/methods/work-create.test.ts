import { describe, expect, it } from 'vitest'
import { RpcDispatcher } from '../dispatcher'
import type { RpcRequest } from '../core'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { WORK_CREATE_METHODS } from './work-create'

function makeRequest(params: unknown): RpcRequest {
  return { id: 'req-1', authToken: 'tok', method: 'work.create', params }
}

function dispatcherWith(intake: Record<string, unknown> | null) {
  const runtime = {
    getRuntimeId: () => 'test-runtime',
    getIntakeService: () => intake,
    listProjectGroups: () => [],
    listFolderWorkspaces: () => []
  } as unknown as OrcaRuntimeService
  return new RpcDispatcher({ runtime, methods: WORK_CREATE_METHODS })
}

describe('work.create RPC', () => {
  it('is unavailable on a runtime without the desktop main process (remote serve)', async () => {
    const response = await dispatcherWith(null).dispatch(makeRequest({ name: 'Remote' }))

    expect(response).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('work_create_unavailable') }
    })
  })

  it('reads the folder rule from the intake settings', async () => {
    const intake = {
      getSettings: () => ({
        folderRule: { baseFolder: null, subPathFormat: '{title}', weekStartDay: 4 }
      })
    }

    const response = await dispatcherWith(intake).dispatch(makeRequest({ name: 'No rule' }))

    expect(response).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('work_folder_rule_missing') }
    })
  })

  it('rejects a request without a name', async () => {
    const response = await dispatcherWith(null).dispatch(makeRequest({}))

    expect(response).toMatchObject({ ok: false, error: { message: 'Missing Work name' } })
  })
})
