import { afterEach, describe, expect, it, vi } from 'vitest'
import { OrchestrationDb } from '../../orchestration/db'
import type { WorkerCandidate } from '../../orchestration/worker-selection'
import { OrcaRuntimeService } from '../../orca-runtime'
import { hostInstallsClaudeWaiterHook } from '../../../claude/orchestration-wait-hook'
import { ORCHESTRATION_METHODS } from './orchestration'
import type { WorkerStartResult } from './orchestration-worker-start'

const PANE = 'tab-w:22222222-2222-4222-8222-222222222222'

function worker(extra: Partial<WorkerCandidate> = {}): WorkerCandidate {
  return {
    handle: 'term_w',
    connected: true,
    sleeping: false,
    takesMessages: true,
    agent: 'running',
    registered: true,
    paneKnown: true,
    ...extra
  }
}

describe('orchestration.workerStart', () => {
  let db: OrchestrationDb
  let runtime: OrcaRuntimeService

  function setup(candidates: WorkerCandidate[], installsWaiterHook = true) {
    db = new OrchestrationDb(':memory:')
    runtime = new OrcaRuntimeService()
    runtime.setOrchestrationDb(db)
    const list = [...candidates]
    vi.spyOn(runtime, 'listWorkerCandidates').mockImplementation(async () => ({
      worktreeId: 'repo::/w',
      installsWaiterHook,
      candidates: [...list]
    }))
    vi.spyOn(runtime, 'resolveWorkerWorktreeId').mockResolvedValue('repo::/w')
    vi.spyOn(runtime, 'getTerminalPaneKey').mockImplementation((handle) =>
      handle === 'term_pm' ? null : PANE
    )
    return {
      create: vi.spyOn(runtime, 'createTerminal').mockImplementation(async () => {
        list.push(worker({ handle: 'term_new', agent: 'starting', registered: false }))
        return { handle: 'term_new' } as never
      }),
      watch: vi.spyOn(runtime, 'watchWorkerStart').mockImplementation(() => {}),
      deliver: vi.spyOn(runtime, 'deliverPendingMessagesForHandle').mockImplementation(() => {}),
      typed: vi.spyOn(runtime, 'sendTerminalAgentPrompt').mockResolvedValue(undefined as never),
      waited: vi.spyOn(runtime, 'waitForTerminal')
    }
  }

  function start(params: Record<string, unknown>): Promise<WorkerStartResult> {
    const method = ORCHESTRATION_METHODS.find((m) => m.name === 'orchestration.workerStart')!
    return method.handler(
      method.params!.parse({ worktree: 'id:repo::/w', from: 'term_pm', ...params }),
      { runtime } as never
    ) as Promise<WorkerStartResult>
  }

  afterEach(() => {
    db?.close()
    vi.restoreAllMocks()
  })

  it('starts Claude in an empty worktree and returns without waiting for it', async () => {
    const { create, watch, typed, waited, deliver } = setup([])
    const result = await start({ spec: 'build it', taskTitle: 'Build', title: 'api-worker' })
    expect(create).toHaveBeenCalledWith('id:repo::/w', { command: 'claude', title: 'api-worker' })
    expect(result).toMatchObject({
      handle: 'term_new',
      created: true,
      delivery: { state: 'queued', via: 'hook' }
    })
    expect(waited).not.toHaveBeenCalled()
    expect(typed).not.toHaveBeenCalled()
    expect(watch).toHaveBeenCalledWith({
      dispatchId: result.dispatchId,
      taskId: result.taskId,
      workerHandle: 'term_new',
      workerPaneKey: PANE
    })
    // Why: the hold must stand before anything tries to deliver.
    expect(watch.mock.invocationCallOrder[0]).toBeLessThan(deliver.mock.invocationCallOrder[0])
    expect(db.getMessageById(result.messageId!)?.body).toContain('build it')
    expect(db.getDispatchContextById(result.dispatchId)).toMatchObject({
      coordinator_handle: 'term_pm',
      assignee_handle: 'term_new'
    })
  })

  it('reuses the resident worker, watching only one that has yet to register', async () => {
    const ready = setup([worker()])
    const result = await start({ spec: 'x' })
    expect(result).toMatchObject({ handle: 'term_w', created: false })
    expect(ready.create).not.toHaveBeenCalled()
    expect(ready.watch).not.toHaveBeenCalled()
    db.close()
    vi.restoreAllMocks()

    const sleeping = setup([worker({ sleeping: true, connected: false, agent: 'none' })])
    expect((await start({ spec: 'x' })).handle).toBe('term_w')
    expect(sleeping.watch).toHaveBeenCalledOnce()
  })

  it('refuses a worker with an open task and leaves no task row behind', async () => {
    setup([worker()])
    const first = await start({ spec: 'one' })
    await expect(start({ spec: 'two' })).rejects.toMatchObject({
      code: 'worker_busy',
      data: { handle: 'term_w', taskId: first.taskId, dispatchId: first.dispatchId }
    })
    expect(db.listTasks()).toHaveLength(1)
    db.updateTaskStatus(first.taskId, 'completed')
    await expect(start({ spec: 'two' })).resolves.toMatchObject({ handle: 'term_w' })
  })

  it('starts no second agent beside a terminal it cannot identify', async () => {
    const { create } = setup([worker({ paneKnown: false, registered: false })])
    await expect(start({ spec: 'x' })).rejects.toMatchObject({
      code: 'worker_unidentified',
      data: { handles: ['term_w'] },
      message: expect.stringContaining('Open the worktree once')
    })
    expect(create).not.toHaveBeenCalled()
    expect(db.listTasks()).toHaveLength(0)
  })

  it('answers worker_busy when the unidentified terminal has an open task', async () => {
    const { create } = setup([worker({ paneKnown: false, registered: false })])
    const task = db.createTask({ spec: 'open' })
    db.createDispatchContext(task.id, 'term_w', undefined, { coordinatorHandle: 'term_pm' })
    await expect(start({ spec: 'x' })).rejects.toMatchObject({
      code: 'worker_busy',
      data: { handle: 'term_w', taskId: task.id }
    })
    expect(create).not.toHaveBeenCalled()
  })

  it('opens one terminal when two starts race on an empty worktree', async () => {
    const { create } = setup([])
    const results = await Promise.allSettled([start({ spec: 'a' }), start({ spec: 'b' })])
    expect(create).toHaveBeenCalledOnce()
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected'])
  })

  it('opens one terminal when the racing starts name the worktree differently', async () => {
    const { create } = setup([])
    await Promise.allSettled([
      start({ spec: 'a', worktree: 'id:repo::/w' }),
      start({ spec: 'b', worktree: 'path:/w' })
    ])
    expect(create).toHaveBeenCalledOnce()
  })

  it('takes an existing ready task, and refuses a finished one before opening a terminal', async () => {
    const { create } = setup([])
    const done = db.createTask({ spec: 'done' })
    db.updateTaskStatus(done.id, 'completed')
    await expect(start({ task: done.id })).rejects.toThrow('only ready tasks')
    expect(create).not.toHaveBeenCalled()
    const ready = db.createTask({ spec: 'ready' })
    expect((await start({ task: ready.id })).taskId).toBe(ready.id)
  })

  it('needs exactly one of --task and --spec', async () => {
    setup([])
    expect(() => start({})).toThrow('exactly one')
    expect(() => start({ task: 't', spec: 's' })).toThrow('exactly one')
  })

  it('keeps pasting for an agent that takes no messages', async () => {
    const { typed, watch } = setup([worker({ takesMessages: false, registered: false })])
    vi.spyOn(runtime, 'isTerminalRunningAgent').mockResolvedValue(true)
    const result = await start({ spec: 'codex work' })
    expect(typed).toHaveBeenCalledWith('term_w', expect.stringContaining('codex work'))
    expect(result.delivery).toEqual({ state: 'sent', via: 'terminal-input' })
    expect(watch).not.toHaveBeenCalled()
  })

  it('leaves hosts without the waiter hook on the existing delivery and says so', async () => {
    const { watch } = setup([], false)
    const result = await start({ spec: 'remote work' })
    expect(result.delivery).toEqual({ state: 'queued', via: 'hook-or-terminal-input' })
    expect(watch).not.toHaveBeenCalled()
  })
})

describe('hostInstallsClaudeWaiterHook', () => {
  it.each([
    ['local macOS', 'darwin', null, true],
    ['local Linux', 'linux', null, true],
    ['SSH from macOS', 'darwin', 'ssh-1', false],
    ['Windows', 'win32', null, false],
    ['WSL (a Windows host)', 'win32', null, false],
    ['SSH from Windows', 'win32', 'ssh-1', false]
  ] as const)('knows whether %s has the waiter hook', (_name, platform, connectionId, expected) => {
    expect(hostInstallsClaudeWaiterHook({ platform, connectionId })).toBe(expected)
  })
})
