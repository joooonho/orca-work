import { describe, expect, it } from 'vitest'
import {
  PERMISSION_HOLD_BUDGET_MS,
  type PermissionDecision,
  type PermissionHoldChannel,
  type PermissionHoldRequest
} from '../../agent-hooks/orchestration-permission-hold'
import type { OrchestrationPermissionAnswers } from '../../../shared/types'
import {
  heldPermissionReport,
  PermissionHolds,
  type HeldPermission,
  type PermissionHoldsDeps
} from './permission-holds'
import type { WatchedDispatch } from './worker-report'

const WORKER_PANE = 'tab-w:leaf-w'
const PM_PANE = 'tab-pm:leaf-pm'
const DISPATCH: WatchedDispatch = {
  dispatchId: 'ctx_1',
  taskId: 'task_1',
  workerHandle: 'term_worker',
  workerPaneKey: WORKER_PANE
}
const PM = { handle: 'term_pm', paneKey: PM_PANE }

type Channel = PermissionHoldChannel & {
  answers: (PermissionDecision | null)[]
  hangUp: () => void
}

function channel(): Channel {
  const answers: (PermissionDecision | null)[] = []
  const onClose: (() => void)[] = []
  return {
    answers,
    respond: (decision) => {
      answers.push(decision)
    },
    onClose: (callback) => {
      onClose.push(callback)
    },
    hangUp: () => onClose.forEach((callback) => callback())
  }
}

function setup(overrides: Partial<PermissionHoldsDeps> = {}) {
  let now = 1_000_000
  let mode: OrchestrationPermissionAnswers = 'allow-and-deny'
  let ids = 0
  const timers: { at: number; callback: () => void; cleared: boolean }[] = []
  const held: HeldPermission[] = []
  let resolvedInTranscript = false
  const paneOf: Record<string, string> = { term_pm: PM_PANE, term_worker: WORKER_PANE }
  const holds = new PermissionHolds({
    now: () => now,
    setTimer: (callback, ms) => {
      const timer = { at: now + ms, callback, cleared: false }
      timers.push(timer)
      return timer as unknown as ReturnType<typeof setTimeout>
    },
    clearTimer: (timer) => {
      ;(timer as unknown as { cleared: boolean }).cleared = true
    },
    newId: () => `perm_${++ids}`,
    mode: () => mode,
    findOpenDispatch: (paneKey) => (paneKey === WORKER_PANE ? DISPATCH : null),
    mainSessionId: (paneKey) => (paneKey === WORKER_PANE ? 'session-main' : null),
    dispatchParties: (dispatchId) =>
      dispatchId === DISPATCH.dispatchId ? { coordinator: 'term_pm', worker: 'term_worker' } : null,
    isToolCallResolved: async () => resolvedInTranscript,
    isCaller: (caller, handle) =>
      caller.handle === handle || (caller.paneKey !== null && caller.paneKey === paneOf[handle]),
    onHeld: (hold) => held.push(hold),
    ...overrides
  })
  holds.observeHook({
    paneKey: WORKER_PANE,
    hookEventName: 'PreToolUse',
    sessionId: 'session-main',
    toolName: 'Bash',
    toolUseId: 'toolu_1'
  })
  return {
    holds,
    held,
    setMode: (next: OrchestrationPermissionAnswers) => {
      mode = next
    },
    advance: (ms: number) => {
      now += ms
      for (const timer of timers) {
        if (!timer.cleared && timer.at <= now) {
          timer.cleared = true
          timer.callback()
        }
      }
    },
    resolveInTranscript: () => {
      resolvedInTranscript = true
    }
  }
}

const BASH: PermissionHoldRequest = {
  paneKey: WORKER_PANE,
  sessionId: 'session-main',
  toolName: 'Bash',
  toolInputPreview: '{"command":"git push origin main"}'
}

describe('PermissionHolds.hold', () => {
  it('holds a dispatched worker prompt and tells the watch, keyed by the PreToolUse id', () => {
    const { holds, held } = setup()
    expect(holds.hold(BASH, channel())).toBe(true)
    expect(held).toEqual([
      expect.objectContaining({
        id: 'perm_1',
        coordinator: 'term_pm',
        toolName: 'Bash',
        toolUseId: 'toolu_1',
        expiresAt: 1_000_000 + PERMISSION_HOLD_BUDGET_MS,
        mode: 'allow-and-deny'
      })
    ])
    expect(holds.openFor(WORKER_PANE)?.id).toBe('perm_1')
  })

  it.each([
    ['the setting is off', () => setup(), (s: ReturnType<typeof setup>) => s.setMode('off'), BASH],
    ['it is a question card', () => setup(), () => {}, { ...BASH, toolName: 'AskUserQuestion' }],
    [
      'the pane has no open dispatch',
      () => setup(),
      () => {},
      { ...BASH, paneKey: 'tab-x:leaf-x' }
    ],
    [
      'another session asks (nested claude -p)',
      () => setup(),
      () => {},
      { ...BASH, sessionId: 'session-nested' }
    ],
    ['the main session is unknown', () => setup({ mainSessionId: () => null }), () => {}, BASH],
    [
      'no coordinator is known',
      () => setup({ dispatchParties: () => ({ coordinator: null, worker: 'term_worker' }) }),
      () => {},
      BASH
    ],
    [
      'the worker dispatched its own task',
      () =>
        setup({ dispatchParties: () => ({ coordinator: 'term_worker', worker: 'term_worker' }) }),
      () => {},
      BASH
    ]
  ])('leaves the prompt to the human at once when %s', (_label, make, arrange, request) => {
    const state = make()
    arrange(state)
    const ch = channel()
    expect(state.holds.hold(request, ch)).toBe(false)
    expect(state.held).toEqual([])
    expect(ch.answers).toEqual([])
  })
})

describe('PermissionHolds.answer', () => {
  it('applies the coordinator allow to that one prompt', async () => {
    const { holds } = setup()
    const ch = channel()
    holds.hold(BASH, ch)
    await expect(
      holds.answer({ dispatchId: 'ctx_1', caller: PM, decision: 'allow' })
    ).resolves.toEqual({ status: 'applied', requestId: 'perm_1', decision: 'allow' })
    expect(ch.answers).toEqual([{ behavior: 'allow' }])
    expect(holds.openFor(WORKER_PANE)).toBeNull()
  })

  it('passes the deny reason to the worker', async () => {
    const { holds } = setup()
    const ch = channel()
    holds.hold(BASH, ch)
    await holds.answer({
      dispatchId: 'ctx_1',
      caller: PM,
      decision: 'deny',
      reason: 'push is the PM’s job'
    })
    expect(ch.answers).toEqual([
      { behavior: 'deny', message: 'Denied by the coordinator: push is the PM’s job' }
    ])
  })

  it('lets the first answer win; a second answer is already-resolved', async () => {
    const { holds } = setup()
    const ch = channel()
    holds.hold(BASH, ch)
    await holds.answer({ dispatchId: 'ctx_1', caller: PM, decision: 'allow' })
    await expect(
      holds.answer({ dispatchId: 'ctx_1', caller: PM, decision: 'deny', reason: 'late' })
    ).resolves.toEqual({ status: 'already-resolved', requestId: 'perm_1', outcome: 'allowed' })
    expect(ch.answers).toHaveLength(1)
  })

  it('reports already-resolved after the human pressed Yes (PostToolUse of that call)', async () => {
    const { holds } = setup()
    const ch = channel()
    holds.hold(BASH, ch)
    holds.observeHook({
      paneKey: WORKER_PANE,
      hookEventName: 'PostToolUse',
      sessionId: 'session-main',
      toolUseId: 'toolu_1'
    })
    expect(ch.answers).toEqual([null])
    await expect(
      holds.answer({ dispatchId: 'ctx_1', caller: PM, decision: 'allow' })
    ).resolves.toEqual({
      status: 'already-resolved',
      requestId: 'perm_1',
      outcome: 'human-answered'
    })
  })

  it('reports already-resolved after the human pressed Esc or No (the hook went away)', async () => {
    const { holds } = setup()
    const ch = channel()
    holds.hold(BASH, ch)
    ch.hangUp()
    await expect(
      holds.answer({ dispatchId: 'ctx_1', caller: PM, decision: 'allow' })
    ).resolves.toEqual({ status: 'already-resolved', requestId: 'perm_1', outcome: 'hook-gone' })
  })

  it('checks the transcript before answering, in case the Yes hook is still in flight', async () => {
    const state = setup()
    const ch = channel()
    state.holds.hold(BASH, ch)
    state.resolveInTranscript()
    await expect(
      state.holds.answer({ dispatchId: 'ctx_1', caller: PM, decision: 'allow' })
    ).resolves.toMatchObject({ status: 'already-resolved', outcome: 'human-answered' })
    expect(ch.answers).toEqual([null])
  })

  it('releases the prompt to the human when the hold budget ends', async () => {
    const state = setup()
    const ch = channel()
    state.holds.hold(BASH, ch)
    state.advance(PERMISSION_HOLD_BUDGET_MS - 1)
    expect(ch.answers).toEqual([])
    state.advance(1)
    expect(ch.answers).toEqual([null])
    await expect(
      state.holds.answer({ dispatchId: 'ctx_1', caller: PM, decision: 'allow' })
    ).resolves.toEqual({ status: 'expired', requestId: 'perm_1' })
  })

  it('answers no-request when nothing was held for the dispatch', async () => {
    const { holds } = setup()
    await expect(
      holds.answer({ dispatchId: 'ctx_1', caller: PM, decision: 'allow' })
    ).resolves.toEqual({ status: 'no-request' })
  })

  it('accepts the coordinator by pane after its handle was reminted', async () => {
    const { holds } = setup()
    holds.hold(BASH, channel())
    await expect(
      holds.answer({
        dispatchId: 'ctx_1',
        caller: { handle: 'term_pm_reminted', paneKey: PM_PANE },
        decision: 'allow'
      })
    ).resolves.toMatchObject({ status: 'applied' })
  })

  it.each([
    ['another terminal', { handle: 'term_other', paneKey: 'tab-o:leaf-o' }],
    ['the worker itself', { handle: 'term_worker', paneKey: WORKER_PANE }],
    ['the worker borrowing the coordinator handle', { handle: 'term_pm', paneKey: WORKER_PANE }]
  ])('refuses %s', async (_label, caller) => {
    const { holds } = setup()
    const ch = channel()
    holds.hold(BASH, ch)
    await expect(
      holds.answer({ dispatchId: 'ctx_1', caller, decision: 'allow' })
    ).rejects.toMatchObject({ code: 'not-coordinator' })
    expect(ch.answers).toEqual([])
  })

  it('needs a reason to deny', async () => {
    const { holds } = setup()
    holds.hold(BASH, channel())
    await expect(
      holds.answer({ dispatchId: 'ctx_1', caller: PM, decision: 'deny', reason: '  ' })
    ).rejects.toMatchObject({ code: 'missing-reason' })
  })

  it('refuses an unknown dispatch', async () => {
    const { holds } = setup()
    await expect(
      holds.answer({ dispatchId: 'ctx_nope', caller: PM, decision: 'allow' })
    ).rejects.toMatchObject({ code: 'unknown-dispatch' })
  })

  it('asks for --request when two prompts are held for one dispatch', async () => {
    const { holds } = setup()
    const first = channel()
    const second = channel()
    holds.hold(BASH, first)
    holds.hold({ ...BASH, toolName: 'Write' }, second)
    await expect(
      holds.answer({ dispatchId: 'ctx_1', caller: PM, decision: 'allow' })
    ).rejects.toMatchObject({ code: 'ambiguous-request' })
    await holds.answer({ dispatchId: 'ctx_1', requestId: 'perm_2', caller: PM, decision: 'allow' })
    expect(first.answers).toEqual([])
    expect(second.answers).toEqual([{ behavior: 'allow' }])
  })
})

describe('the orchestrationWorkerPermissionAnswers setting', () => {
  it('deny-only refuses allow but applies deny', async () => {
    const state = setup()
    state.setMode('deny-only')
    const ch = channel()
    state.holds.hold(BASH, ch)
    await expect(
      state.holds.answer({ dispatchId: 'ctx_1', caller: PM, decision: 'allow' })
    ).rejects.toMatchObject({ code: 'allow-disabled' })
    expect(ch.answers).toEqual([])
    await expect(
      state.holds.answer({ dispatchId: 'ctx_1', caller: PM, decision: 'deny', reason: 'no' })
    ).resolves.toMatchObject({ status: 'applied', decision: 'deny' })
  })

  it('off holds nothing and refuses answers', async () => {
    const state = setup()
    state.setMode('off')
    expect(state.holds.hold(BASH, channel())).toBe(false)
    await expect(
      state.holds.answer({ dispatchId: 'ctx_1', caller: PM, decision: 'deny', reason: 'no' })
    ).rejects.toMatchObject({ code: 'answers-off' })
  })
})

describe('PermissionHolds.observeHook', () => {
  it('keeps the hold through a PostToolUse of another call, a subagent or another session', () => {
    const { holds } = setup()
    const ch = channel()
    holds.hold(BASH, ch)
    holds.observeHook({
      paneKey: WORKER_PANE,
      hookEventName: 'PostToolUse',
      toolUseId: 'toolu_other'
    })
    holds.observeHook({ paneKey: WORKER_PANE, hookEventName: 'Stop', agentId: 'agent-1' })
    holds.observeHook({ paneKey: WORKER_PANE, hookEventName: 'Stop', sessionId: 'session-nested' })
    holds.observeHook({ paneKey: 'tab-x:leaf-x', hookEventName: 'Stop' })
    expect(ch.answers).toEqual([])
  })

  it.each(['UserPromptSubmit', 'Stop', 'StopFailure'])(
    'lets the prompt go once %s shows Claude moved on',
    (hookEventName) => {
      const { holds } = setup()
      const ch = channel()
      holds.hold(BASH, ch)
      holds.observeHook({ paneKey: WORKER_PANE, hookEventName, sessionId: 'session-main' })
      expect(ch.answers).toEqual([null])
    }
  )

  it('answers every open hold with no decision when the app closes', () => {
    const { holds } = setup()
    const ch = channel()
    holds.hold(BASH, ch)
    holds.dispose()
    expect(ch.answers).toEqual([null])
  })
})

describe('heldPermissionReport and wasHeld', () => {
  it('files the hold as a waiting-human report keyed like the 60s wait', () => {
    const { holds, held } = setup()
    holds.hold(BASH, channel())
    expect(heldPermissionReport(held[0]!)).toEqual({
      kind: 'waiting-human',
      dispatch: DISPATCH,
      turnKey: 'toolu_1',
      toolName: 'Bash',
      toolUseId: 'toolu_1',
      toolInputPreview: BASH.toolInputPreview,
      permissionRequestId: 'perm_1',
      permissionExpiresAt: 1_000_000 + PERMISSION_HOLD_BUDGET_MS,
      permissionAnswerMode: 'allow-and-deny'
    })
  })

  it('keys a prompt with no PreToolUse id by the request id', () => {
    const { holds, held } = setup()
    holds.hold({ ...BASH, toolName: 'Write' }, channel())
    expect(heldPermissionReport(held[0]!)).toMatchObject({ turnKey: 'perm-perm_1' })
    expect(held[0]?.toolUseId).toBeNull()
  })

  it('tells the 60s rule a held prompt was already reported, open or answered', async () => {
    const { holds } = setup()
    expect(holds.wasHeld(WORKER_PANE, 'toolu_1', 0)).toBe(false)
    holds.hold(BASH, channel())
    expect(holds.wasHeld(WORKER_PANE, 'toolu_1', 0)).toBe(true)
    expect(holds.wasHeld(WORKER_PANE, 'toolu_other', 0)).toBe(false)
    expect(holds.wasHeld(WORKER_PANE, null, 1_000_000)).toBe(true)
    await holds.answer({ dispatchId: 'ctx_1', caller: PM, decision: 'allow' })
    expect(holds.wasHeld(WORKER_PANE, 'toolu_1', 0)).toBe(true)
  })
})
