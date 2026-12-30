import { afterEach, describe, expect, it, vi } from 'vitest'
import { OrchestrationDb } from '../../orchestration/db'
import { OrcaRuntimeService } from '../../orca-runtime'
import { ORCHESTRATION_METHODS } from './orchestration'

const PM_PANE = 'tab-pm:11111111-1111-4111-8111-111111111111'
const WORKER_PANE = 'tab-w:22222222-2222-4222-8222-222222222222'
const OTHER_PANE = 'tab-x:33333333-3333-4333-8333-333333333333'

describe('orchestration.taskUpdate --note', () => {
  let db: OrchestrationDb
  let runtime: OrcaRuntimeService

  function setup() {
    db = new OrchestrationDb(':memory:')
    runtime = new OrcaRuntimeService()
    runtime.setOrchestrationDb(db)
    vi.spyOn(runtime, 'getTerminalPaneKey').mockImplementation(
      (handle) => ({ term_pm: PM_PANE, term_w: WORKER_PANE, term_x: OTHER_PANE })[handle] ?? null
    )
    const task = db.createTask({ spec: 'work' })
    const ctx = db.createDispatchContext(task.id, 'term_w', WORKER_PANE, {
      coordinatorHandle: 'term_pm'
    })
    return { task, ctx }
  }

  async function call(name: string, params: Record<string, unknown>) {
    const method = ORCHESTRATION_METHODS.find((entry) => entry.name === name)!
    return (await method.handler(method.params!.parse(params), { runtime } as never)) as {
      tasks: Record<string, unknown>[]
    }
  }

  afterEach(() => {
    db.close()
    vi.restoreAllMocks()
  })

  it('records a note without a message, a wake or a status change', async () => {
    const { task } = setup()
    const deliver = vi.spyOn(runtime, 'deliverPendingMessagesForHandle')
    const notify = vi.spyOn(runtime, 'notifyMessageArrived')
    await call('orchestration.taskUpdate', {
      id: task.id,
      note: 'tests written',
      from: 'term_w',
      senderPaneKey: WORKER_PANE
    })
    expect(db.getInbox(10)).toEqual([])
    expect(deliver).not.toHaveBeenCalled()
    expect(notify).not.toHaveBeenCalled()
    const { tasks } = await call('orchestration.taskList', { brief: true })
    expect(tasks[0]).toMatchObject({ status: 'dispatched', progress_note: 'tests written' })
    expect(tasks[0].progress_note_at).toEqual(expect.any(String))
  })

  it('lets the coordinator write it and refuses anyone else, even under a borrowed handle', async () => {
    const { task, ctx } = setup()
    await call('orchestration.taskUpdate', { id: task.id, note: 'from pm', from: 'term_pm' })
    expect(db.getDispatchContextById(ctx.id)?.progress_note).toBe('from pm')
    for (const from of ['term_x', 'term_w', 'term_pm']) {
      await expect(
        call('orchestration.taskUpdate', {
          id: task.id,
          note: 'hijack',
          from,
          senderPaneKey: OTHER_PANE
        })
      ).rejects.toThrow('Only the worker or the coordinator')
    }
    expect(db.getDispatchContextById(ctx.id)?.progress_note).toBe('from pm')
  })

  it('limits the text to 500 characters and needs an open dispatch', async () => {
    const { task } = setup()
    const note = (value: string) =>
      call('orchestration.taskUpdate', { id: task.id, note: value, from: 'term_w' })
    await expect(note('x'.repeat(501))).rejects.toThrow('limited to 500')
    await note('x'.repeat(500))
    db.updateTaskStatus(task.id, 'completed')
    await expect(note('late')).rejects.toThrow('no open dispatch')
  })

  it('still needs --status when there is no note', async () => {
    const { task } = setup()
    await expect(call('orchestration.taskUpdate', { id: task.id })).rejects.toThrow(
      'Missing --status'
    )
  })
})
