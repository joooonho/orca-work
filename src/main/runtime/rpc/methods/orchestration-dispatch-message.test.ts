import { afterEach, describe, expect, it, vi } from 'vitest'
import { ORCHESTRATION_METHODS } from './orchestration'
import type { RpcContext } from '../core'
import { OrchestrationDb } from '../../orchestration/db'
import { OrcaRuntimeService } from '../../orca-runtime'
import { WAKE_BANNER_MAX_CHARS } from '../../orchestration-wake-delivery'

describe('orchestration.dispatch --inject to a Claude worker', () => {
  let db: OrchestrationDb
  let runtime: OrcaRuntimeService
  let ctx: RpcContext

  function setup(): void {
    db = new OrchestrationDb(':memory:')
    runtime = new OrcaRuntimeService()
    runtime.setOrchestrationDb(db)
    ctx = { runtime }
    vi.spyOn(runtime, 'prefersOrchestrationMessageDelivery').mockReturnValue(true)
  }

  afterEach(() => {
    db.close()
    vi.restoreAllMocks()
  })

  async function dispatch(params: Record<string, unknown>) {
    const method = ORCHESTRATION_METHODS.find((m) => m.name === 'orchestration.dispatch')!
    return method.handler(method.params!.parse(params), ctx) as Promise<{
      injected: boolean
      deliveredAs?: string
      messageId?: string
      taskBriefPath?: string
      dispatch: { id: string; status: string }
    }>
  }

  it('publishes the preamble as a dispatch message and never writes to the terminal', async () => {
    setup()
    const task = db.createTask({ spec: 'line one\nline two' })
    const agentPrompt = vi.spyOn(runtime, 'sendTerminalAgentPrompt')
    const rawSend = vi.spyOn(runtime, 'sendTerminal')
    const wake = vi.spyOn(runtime, 'wakeSleepingTerminalIfNeeded')
    const deliver = vi
      .spyOn(runtime, 'deliverPendingMessagesForHandle')
      .mockImplementation(() => {})

    const result = await dispatch({ task: task.id, to: 'term_w', inject: true, from: 'term_pm' })

    expect(agentPrompt).not.toHaveBeenCalled()
    expect(rawSend).not.toHaveBeenCalled()
    // Why: a slept Claude worker is resumed by the message (C), not woken and typed into.
    expect(wake).not.toHaveBeenCalled()
    expect(deliver).toHaveBeenCalledWith('term_w')
    expect(result).toMatchObject({ injected: true, deliveredAs: 'message' })
    expect(result.dispatch.status).toBe('dispatched')

    const message = db.getMessageById(result.messageId!)!
    expect(message.type).toBe('dispatch')
    expect(message.to_handle).toBe('term_w')
    expect(message.from_handle).toBe('term_pm')
    expect(message.body).toContain('=== TASK ===\nline one\nline two')
    expect(message.body).toContain(`--dispatch-id ${result.dispatch.id}`)
    expect(JSON.parse(message.payload!)).toEqual({
      taskId: task.id,
      dispatchId: result.dispatch.id
    })
    expect(result.taskBriefPath).toBeUndefined()
  })

  it('moves a task spec too long for one hook output into a file the preamble points at', async () => {
    setup()
    const spec = `BIG-SPEC ${'s'.repeat(WAKE_BANNER_MAX_CHARS)}`
    const task = db.createTask({ spec })
    vi.spyOn(runtime, 'deliverPendingMessagesForHandle').mockImplementation(() => {})
    const writeBrief = vi
      .spyOn(runtime, 'writeDispatchTaskBrief')
      .mockReturnValue('/tmp/orca/briefs/ctx.md')

    const result = await dispatch({ task: task.id, to: 'term_w', inject: true })

    expect(writeBrief).toHaveBeenCalledWith(result.dispatch.id, spec)
    expect(result.taskBriefPath).toBe('/tmp/orca/briefs/ctx.md')
    const message = db.getMessageById(result.messageId!)!
    expect(message.body.length).toBeLessThan(WAKE_BANNER_MAX_CHARS)
    expect(message.body).not.toContain('BIG-SPEC')
    expect(message.body).toContain('/tmp/orca/briefs/ctx.md')
    // Why: the lifecycle commands (worker_done, heartbeat, ask) stay inline; only the spec moves.
    expect(message.body).toContain('--type worker_done')
  })

  async function call(name: string, params: Record<string, unknown>) {
    const method = ORCHESTRATION_METHODS.find((m) => m.name === name)!
    return method.handler(method.params!.parse(params), ctx)
  }

  it('keeps the dispatch message out of lifecycle-filtered checks and unread for the worker', async () => {
    setup()
    const task = db.createTask({ spec: 'filtered work' })
    vi.spyOn(runtime, 'deliverPendingMessagesForHandle').mockImplementation(() => {})
    const result = await dispatch({ task: task.id, to: 'term_w', inject: true, from: 'term_pm' })

    for (const terminal of ['term_w', 'term_pm']) {
      const checked = (await call('orchestration.check', {
        terminal,
        types: 'worker_done,escalation,decision_gate'
      })) as { count: number }
      expect(checked.count).toBe(0)
    }
    const message = db.getMessageById(result.messageId!)!
    // Why: a filtered check must not consume the task; the hook/wake path still has to deliver it.
    expect(message.read).toBe(0)
    expect(db.getUndeliveredUnreadMessages('term_w').map((m) => m.id)).toEqual([message.id])
  })

  it('completes the task when the worker reports worker_done with the dispatched ids', async () => {
    setup()
    vi.spyOn(runtime, 'getTerminalPaneKey').mockImplementation((handle) =>
      handle === 'term_w' ? 'tab_w:leaf_w' : null
    )
    vi.spyOn(runtime, 'deliverPendingMessagesForHandle').mockImplementation(() => {})
    vi.spyOn(runtime, 'notifyMessageArrived').mockImplementation(() => {})
    const task = db.createTask({ spec: 'report back' })
    const result = await dispatch({ task: task.id, to: 'term_w', inject: true, from: 'term_pm' })
    const { taskId, dispatchId } = JSON.parse(db.getMessageById(result.messageId!)!.payload!) as {
      taskId: string
      dispatchId: string
    }

    await call('orchestration.send', {
      from: 'term_w',
      to: 'term_pm',
      subject: 'Done',
      type: 'worker_done',
      payload: JSON.stringify({ taskId, dispatchId })
    })

    expect(db.getTask(task.id)?.status).toBe('completed')
    expect(db.getDispatchContextById(dispatchId)?.status).toBe('completed')
  })

  it('keeps pasting into agents Orca still delivers to through the terminal', async () => {
    setup()
    vi.mocked(runtime.prefersOrchestrationMessageDelivery).mockReturnValue(false)
    const task = db.createTask({ spec: 'codex work' })
    vi.spyOn(runtime, 'isTerminalRunningAgent').mockResolvedValue(true)
    const agentPrompt = vi.spyOn(runtime, 'sendTerminalAgentPrompt').mockResolvedValue({
      handle: 'term_codex',
      accepted: true,
      bytesWritten: 1
    })

    const result = await dispatch({ task: task.id, to: 'term_codex', inject: true })

    expect(agentPrompt).toHaveBeenCalledWith('term_codex', expect.stringContaining('codex work'))
    expect(result.deliveredAs).toBeUndefined()
    expect(db.getInbox().filter((m) => m.type === 'dispatch')).toEqual([])
  })
})
