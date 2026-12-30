import { describe, expect, it, vi } from 'vitest'
import { RpcDispatcher } from '../dispatcher'
import type { RpcRequest } from '../core'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { SCHEDULE_ITEM_METHODS } from './schedule-item'

function makeRequest(method: string, params?: unknown): RpcRequest {
  return { id: 'req-1', authToken: 'tok', method, params }
}

describe('scheduleItem RPC methods', () => {
  it('routes list/create/update/delete and rejects malformed dates and times at the boundary', async () => {
    const runtime = {
      getRuntimeId: () => 'test-runtime',
      listScheduleItems: vi.fn().mockReturnValue([{ id: 'item-1' }]),
      createScheduleItem: vi.fn().mockResolvedValue({ id: 'item-2' }),
      updateScheduleItem: vi.fn().mockResolvedValue({ id: 'item-1', done: true }),
      deleteScheduleItem: vi.fn().mockResolvedValue({ deleted: true })
    } as unknown as OrcaRuntimeService
    const dispatcher = new RpcDispatcher({ runtime, methods: SCHEDULE_ITEM_METHODS })

    const list = await dispatcher.dispatch(
      makeRequest('scheduleItem.list', { projectGroupId: 'g1', from: '2026-09-01' })
    )
    expect(list).toMatchObject({ result: { items: [{ id: 'item-1' }] } })
    expect(runtime.listScheduleItems).toHaveBeenCalledWith({
      projectGroupId: 'g1',
      from: '2026-09-01'
    })

    await dispatcher.dispatch(
      makeRequest('scheduleItem.create', { title: 'Reply', date: '2026-09-05', time: '14:00' })
    )
    expect(runtime.createScheduleItem).toHaveBeenCalledWith({
      title: 'Reply',
      date: '2026-09-05',
      time: '14:00'
    })

    const badDate = await dispatcher.dispatch(
      makeRequest('scheduleItem.create', { title: 'Reply', date: '2026/09/05' })
    )
    expect('error' in badDate).toBe(true)
    const badTime = await dispatcher.dispatch(
      makeRequest('scheduleItem.create', { title: 'Reply', date: '2026-09-05', time: '9:00' })
    )
    expect('error' in badTime).toBe(true)

    await dispatcher.dispatch(
      makeRequest('scheduleItem.update', {
        scheduleItemId: 'item-1',
        updates: { done: true, time: '' }
      })
    )
    expect(runtime.updateScheduleItem).toHaveBeenCalledWith('item-1', { done: true, time: '' })

    const deleted = await dispatcher.dispatch(
      makeRequest('scheduleItem.delete', { scheduleItemId: 'item-1' })
    )
    expect(deleted).toMatchObject({ result: { deleted: true } })
  })
})
