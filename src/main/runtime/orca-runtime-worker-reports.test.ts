import { afterEach, describe, expect, it, vi } from 'vitest'

const electronMocks = vi.hoisted(() => ({
  BrowserWindow: { fromId: vi.fn() },
  ipcMain: { on: vi.fn(), removeListener: vi.fn(), emit: vi.fn() },
  app: { getPath: vi.fn(() => '/tmp'), isPackaged: false }
}))
vi.mock('electron', () => electronMocks)

import { getDefaultWorkspaceSession } from '../../shared/constants'
import type { OrchestrationWakeListener } from '../agent-hooks/orchestration-wake-poll'
import { OrcaRuntimeService } from './orca-runtime'
import { OrchestrationDb } from './orchestration/db'
import { readOrcaReport } from './orchestration/orca-reports'
import { FINISHED_SILENT_GRACE_MS } from './orchestration/worker-watch'
import { ORCHESTRATION_METHODS } from './rpc/methods/orchestration'

const WORKTREE_ID = 'repo-1::/tmp/worktree-a'
const TAB_ID = 'tab-1'
const LEAF_ID = '11111111-1111-4111-8111-111111111111'
const PANE_KEY = `${TAB_ID}:${LEAF_ID}`
const WINDOW_ID = 1
const MAIN_SESSION = 'session-main'

let settings: Record<string, unknown> = {}

function method(name: string) {
  return ORCHESTRATION_METHODS.find((m) => m.name === name)!
}

async function setup() {
  const runtime = new OrcaRuntimeService(
    {
      getWorkspaceSession: () => getDefaultWorkspaceSession(),
      getAllWorktreeMeta: () => ({}),
      getRepos: () => [],
      getSettings: () => settings
    } as never,
    undefined,
    {
      getAgentStatusSnapshot: () => [
        {
          paneKey: PANE_KEY,
          state: 'working',
          prompt: '',
          agentType: 'claude',
          connectionId: null,
          receivedAt: Date.now(),
          stateStartedAt: Date.now(),
          tabId: TAB_ID,
          worktreeId: WORKTREE_ID
        }
      ]
    }
  )
  const db = new OrchestrationDb(':memory:')
  runtime.setOrchestrationDb(db)
  runtime.setPtyController({
    write: () => true,
    kill: () => true,
    getForegroundProcess: async () => null
  } as never)
  runtime.setNotifier({
    resumeSleepingAgents: vi.fn(),
    orchestrationHeldMessagesChanged: vi.fn()
  } as never)
  runtime.attachWindow(WINDOW_ID)
  electronMocks.BrowserWindow.fromId.mockReturnValue({ isDestroyed: () => false })
  const listener: OrchestrationWakeListener = runtime.attachOrchestrationWakePolls({
    isRegistered: (paneKey) => paneKey === PANE_KEY,
    hasOpenPoll: () => false,
    deliver: () => false,
    registeredSession: (paneKey) => (paneKey === PANE_KEY ? MAIN_SESSION : null)
  })
  runtime.syncWindowGraph(WINDOW_ID, {
    tabs: [
      {
        tabId: TAB_ID,
        worktreeId: WORKTREE_ID,
        title: 'Claude',
        activeLeafId: LEAF_ID,
        layout: null
      }
    ],
    leaves: [
      { tabId: TAB_ID, worktreeId: WORKTREE_ID, leafId: LEAF_ID, paneRuntimeId: 1, ptyId: 'pty-1' }
    ]
  })
  const [terminal] = (await runtime.listTerminals()).terminals
  const worker = terminal!.handle
  const task = db.createTask({
    spec: 'echo hi',
    taskTitle: 'Echo',
    createdByTerminalHandle: 'term_creator'
  })
  const dispatch = method('orchestration.dispatch')
  const { dispatch: ctx } = (await dispatch.handler(
    dispatch.params!.parse({ task: task.id, to: worker, from: 'term_pm' }),
    { runtime } as never
  )) as { dispatch: { id: string; coordinator_handle: string | null } }
  const hook = (hookEventName: string, extra: Record<string, unknown> = {}) =>
    listener.onClaudeHook({
      paneKey: PANE_KEY,
      hookEventName,
      prompt: null,
      transcriptPath: null,
      sessionId: MAIN_SESSION,
      ...extra
    })
  const orcaReports = () =>
    db.getAllMessages('term_pm', 50).filter((message) => message.from_handle === 'orca')
  return { runtime, db, listener, worker, task, ctx, hook, orcaReports }
}

afterEach(() => {
  settings = {}
  electronMocks.BrowserWindow.fromId.mockReset()
  vi.useRealTimers()
})

describe('worker reports through the runtime (59 PR-2)', () => {
  it('records the dispatching coordinator on the dispatch row', async () => {
    const { ctx } = await setup()
    expect(ctx.coordinator_handle).toBe('term_pm')
  })

  it('reports a turn that ended without a report to the coordinator, once', async () => {
    vi.useFakeTimers()
    const { hook, orcaReports, worker, ctx } = await setup()
    hook('UserPromptSubmit')
    hook('Stop', { lastAssistantMessage: 'hi', backgroundTaskCount: 0 })
    await vi.advanceTimersByTimeAsync(FINISHED_SILENT_GRACE_MS)

    const reports = orcaReports()
    expect(reports).toHaveLength(1)
    expect(reports[0]).toMatchObject({
      type: 'escalation',
      subject: '[Orca] 작업자가 보고 없이 턴을 끝냄'
    })
    expect(reports[0].body).toContain(worker)
    expect(readOrcaReport(reports[0])).toMatchObject({
      kind: 'finished-silent',
      dispatchId: ctx.id,
      worker
    })

    hook('Stop', { lastAssistantMessage: 'hi again', backgroundTaskCount: 0 })
    await vi.advanceTimersByTimeAsync(FINISHED_SILENT_GRACE_MS)
    expect(orcaReports()).toHaveLength(1)
  })

  it('stays quiet after worker_done', async () => {
    vi.useFakeTimers()
    const { runtime, hook, orcaReports, worker, task, ctx } = await setup()
    hook('UserPromptSubmit')
    const send = method('orchestration.send')
    await send.handler(
      send.params!.parse({
        to: 'term_pm',
        from: worker,
        type: 'worker_done',
        subject: 'done',
        senderPaneKey: PANE_KEY,
        payload: JSON.stringify({ taskId: task.id, dispatchId: ctx.id })
      }),
      { runtime } as never
    )
    hook('Stop', { lastAssistantMessage: 'sent', backgroundTaskCount: 0 })
    await vi.advanceTimersByTimeAsync(FINISHED_SILENT_GRACE_MS)
    expect(orcaReports()).toEqual([])
  })

  it('reports a StopFailure at once', async () => {
    const { hook, orcaReports } = await setup()
    hook('UserPromptSubmit')
    hook('StopFailure', { error: 'model_not_found', lastAssistantMessage: 'There is an issue' })
    expect(orcaReports().map((m) => m.subject)).toEqual([
      '[Orca] 작업자가 오류로 멈춤: model_not_found'
    ])
  })

  it('reports an exited worker and fails its dispatch', async () => {
    const { runtime, db, orcaReports, ctx } = await setup()
    runtime.onPtyExit('pty-1', 1)
    expect(db.getDispatchContextById(ctx.id)?.status).toBe('failed')
    expect(orcaReports().map((m) => readOrcaReport(m)?.kind)).toEqual(['exited'])
  })

  it('does not call a PTY taken down by app quit an exit', async () => {
    const { runtime, db, orcaReports, ctx } = await setup()
    runtime.markOrchestrationQuitting()
    runtime.onPtyExit('pty-1', 0)
    expect(db.getDispatchContextById(ctx.id)?.status).toBe('dispatched')
    expect(orcaReports()).toEqual([])
  })

  it('reports a worker lost across a restart and fails its dispatch', async () => {
    const { runtime, db, orcaReports, ctx } = await setup()
    runtime.observeLostOrchestrationWorkers([PANE_KEY])
    expect(db.getDispatchContextById(ctx.id)?.status).toBe('failed')
    expect(orcaReports().map((m) => m.subject)).toEqual(['[Orca] 작업자 사라짐(앱 재시작)'])
    runtime.observeLostOrchestrationWorkers([PANE_KEY])
    expect(orcaReports()).toHaveLength(1)
  })

  it('closes the dispatch when the coordinator marks the task failed', async () => {
    const { runtime, db, task, ctx, worker } = await setup()
    const update = method('orchestration.taskUpdate')
    await update.handler(update.params!.parse({ id: task.id, status: 'failed' }), {
      runtime
    } as never)
    expect(db.getDispatchContextById(ctx.id)?.status).toBe('failed')
    expect(db.getActiveDispatchForTerminal(worker)).toBeUndefined()
  })
})

describe('worker permission answers through the runtime (59 PR-5)', () => {
  function heldChannel() {
    const answers: unknown[] = []
    return {
      answers,
      channel: {
        respond: (decision: unknown) => {
          answers.push(decision)
        },
        onClose: () => {}
      }
    }
  }

  const request = {
    paneKey: PANE_KEY,
    sessionId: MAIN_SESSION,
    toolName: 'Bash',
    toolInputPreview: '{"command":"git push origin main"}'
  }

  it('reports the held prompt at once and applies the coordinator answer', async () => {
    const { runtime, hook, orcaReports, ctx } = await setup()
    hook('UserPromptSubmit')
    hook('PreToolUse', { toolName: 'Bash', toolUseId: 'toolu_push' })
    const { answers, channel } = heldChannel()
    expect(runtime.attachOrchestrationPermissionHolds().onPermissionRequest(request, channel)).toBe(
      true
    )

    const reports = orcaReports()
    expect(reports).toHaveLength(1)
    const report = readOrcaReport(reports[0])
    expect(report).toMatchObject({
      kind: 'waiting-human',
      turnKey: 'toolu_push',
      permissionRequestId: expect.stringMatching(/^perm_/)
    })
    expect(reports[0].body).toContain(`orchestration permission --dispatch ${ctx.id} --allow`)

    const permission = method('orchestration.permission')
    const refused = permission.handler(
      permission.params!.parse({ dispatch: ctx.id, allow: true, from: 'term_other' }),
      { runtime } as never
    )
    await expect(refused).rejects.toMatchObject({ code: 'not-coordinator' })

    const result = await permission.handler(
      permission.params!.parse({ dispatch: ctx.id, allow: true, from: 'term_pm' }),
      { runtime } as never
    )
    expect(result).toEqual({
      permission: { status: 'applied', requestId: report?.permissionRequestId, decision: 'allow' }
    })
    expect(answers).toEqual([{ behavior: 'allow' }])
  })

  it('refuses the worker answering its own prompt', async () => {
    const { runtime, hook, worker, ctx } = await setup()
    hook('UserPromptSubmit')
    runtime.attachOrchestrationPermissionHolds().onPermissionRequest(request, heldChannel().channel)
    const permission = method('orchestration.permission')
    await expect(
      permission.handler(
        permission.params!.parse({ dispatch: ctx.id, allow: true, from: worker }),
        { runtime } as never
      )
    ).rejects.toMatchObject({ code: 'not-coordinator' })
  })

  it('holds nothing when the setting is off', async () => {
    settings = { orchestrationWorkerPermissionAnswers: 'off' }
    const { runtime, hook, orcaReports } = await setup()
    hook('UserPromptSubmit')
    expect(
      runtime
        .attachOrchestrationPermissionHolds()
        .onPermissionRequest(request, heldChannel().channel)
    ).toBe(false)
    expect(orcaReports()).toEqual([])
  })

  it('rejects --allow together with --deny, and neither', () => {
    const permission = method('orchestration.permission')
    expect(() => permission.params!.parse({ dispatch: 'ctx_1', allow: true, deny: true })).toThrow()
    expect(() => permission.params!.parse({ dispatch: 'ctx_1' })).toThrow()
  })
})
