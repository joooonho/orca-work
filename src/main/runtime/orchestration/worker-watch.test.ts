import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readClaudeHookWatchFields } from '../../agent-hooks/hook-body-fields'
import {
  FINISHED_SILENT_GRACE_MS,
  WAITING_HUMAN_AFTER_MS,
  WorkerWatch,
  type WorkerHookEvent,
  type WorkerWatchDeps
} from './worker-watch'
import type { WatchedDispatch, WorkerReport } from './worker-report'

const PANE = 'tab-1:11111111-1111-4111-8111-111111111111'
const MAIN_SESSION = 'ebab7125-fef9-446f-8e08-0eef3f7acd42'
const DISPATCH: WatchedDispatch = {
  dispatchId: 'ctx_1',
  taskId: 'task_1',
  workerHandle: 'term_worker',
  workerPaneKey: PANE
}

type Payload = Record<string, unknown>

// Why: real Claude Code 2.1.352 payloads (PR-2 S-1), so field names stay pinned to what Claude sends.
const fixtures = JSON.parse(
  readFileSync(new URL('./__fixtures__/claude-2.1.352-hook-payloads.json', import.meta.url), 'utf8')
) as Record<string, Payload>

/** A hook event as the server hands it over, built from a real 2.1.352 payload. */
function hook(payload: Payload, overrides: Partial<WorkerHookEvent> = {}): WorkerHookEvent {
  return {
    paneKey: PANE,
    hookEventName: payload.hook_event_name as string,
    transcriptPath: '/tmp/t.jsonl',
    ...readClaudeHookWatchFields({ payload: JSON.stringify(payload) }),
    // Why: the fixtures come from two probe sessions; here they all play the worker's main session.
    sessionId: MAIN_SESSION,
    ...overrides
  }
}

function setup(overrides: Partial<WorkerWatchDeps> = {}) {
  const reports: WorkerReport[] = []
  let dispatch: WatchedDispatch | null = DISPATCH
  let mainSession: string | null = MAIN_SESSION
  let restSince: number | null = null
  const resolvedToolCalls = new Set<string>()
  const resolvedCalls: { toolUseId: string | null; since: number }[] = []
  const watch = new WorkerWatch({
    now: () => Date.now(),
    findOpenDispatch: () => dispatch,
    mainSessionId: () => mainSession,
    hasRestMessageSince: (_dispatch, since) => restSince !== null && restSince >= since,
    isToolCallResolved: async (_paneKey, toolUseId, since) => {
      resolvedCalls.push({ toolUseId, since })
      return toolUseId !== null && resolvedToolCalls.has(toolUseId)
    },
    report: (report) => reports.push(report),
    ...overrides
  })
  return {
    watch,
    reports,
    resolvedCalls,
    closeDispatch: () => {
      dispatch = null
    },
    setMainSession: (session: string | null) => {
      mainSession = session
    },
    sendRestMessage: () => {
      restSince = Date.now()
    },
    resolveToolCall: (toolUseId: string) => resolvedToolCalls.add(toolUseId)
  }
}

const startTurn = (watch: WorkerWatch): void => watch.observe(hook(fixtures.userPromptSubmit))

describe('WorkerWatch', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-18T04:00:00.000Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  describe('errored (StopFailure)', () => {
    it('reports at once with the reason and the last words', () => {
      const { watch, reports } = setup()
      startTurn(watch)
      watch.observe(hook(fixtures.stopFailureModelNotFound))
      expect(reports).toEqual([
        expect.objectContaining({
          kind: 'errored',
          dispatch: DISPATCH,
          turnKey: '2026-12-18T04:00:00.000Z',
          error: 'model_not_found',
          lastAssistantMessage: expect.stringContaining('issue with the selected model')
        })
      ])
    })

    it('carries the usage-limit reset time quoted in the last words', () => {
      const { watch, reports } = setup()
      startTurn(watch)
      watch.observe(
        hook({
          ...fixtures.stopFailureModelNotFound,
          error: 'rate_limit',
          last_assistant_message: "You've hit your limit · resets 3pm (Asia/Seoul)"
        })
      )
      expect(reports[0]).toMatchObject({
        kind: 'errored',
        error: 'rate_limit',
        resetsAt: '3pm (Asia/Seoul)'
      })
    })

    it('still reports when the main session is unknown', () => {
      const { watch, reports, setMainSession } = setup()
      setMainSession(null)
      watch.observe(hook(fixtures.stopFailureModelNotFound))
      expect(reports.map((report) => report.kind)).toEqual(['errored'])
    })

    it("ignores another session's failure (a nested claude -p)", () => {
      const { watch, reports } = setup()
      watch.observe(hook(fixtures.stopFailureModelNotFound, { sessionId: 'nested-session' }))
      expect(reports).toEqual([])
    })

    it("ignores a subagent's failure", () => {
      const { watch, reports } = setup()
      watch.observe(hook(fixtures.stopFailureModelNotFound, { agentId: 'a6ebf632f30e09edd' }))
      expect(reports).toEqual([])
    })

    it('does nothing without an open dispatch', () => {
      const { watch, reports, closeDispatch } = setup()
      closeDispatch()
      watch.observe(hook(fixtures.stopFailureModelNotFound))
      expect(reports).toEqual([])
    })

    it('cancels a pending silent-finish judgement of the same turn', async () => {
      const { watch, reports } = setup()
      startTurn(watch)
      watch.observe(hook(fixtures.stop))
      watch.observe(hook(fixtures.stopFailureModelNotFound))
      await vi.advanceTimersByTimeAsync(FINISHED_SILENT_GRACE_MS)
      expect(reports.map((report) => report.kind)).toEqual(['errored'])
    })
  })

  describe('finished-silent (Stop)', () => {
    it('reports after the grace when nothing explains the rest', async () => {
      const { watch, reports } = setup()
      startTurn(watch)
      watch.observe(hook(fixtures.stop))
      await vi.advanceTimersByTimeAsync(FINISHED_SILENT_GRACE_MS - 1)
      expect(reports).toEqual([])
      await vi.advanceTimersByTimeAsync(1)
      expect(reports).toEqual([
        expect.objectContaining({
          kind: 'finished-silent',
          dispatch: DISPATCH,
          turnKey: '2026-12-18T04:00:00.000Z',
          lastAssistantMessage: 'pong'
        })
      ])
    })

    it('is cancelled when a new turn starts within the grace', async () => {
      const { watch, reports } = setup()
      startTurn(watch)
      watch.observe(hook(fixtures.stop))
      await vi.advanceTimersByTimeAsync(5_000)
      // Why: the waiter woke the worker with queued messages; that turn decides on its own Stop.
      watch.observe(hook(fixtures.userPromptSubmitTaskNotification))
      await vi.advanceTimersByTimeAsync(FINISHED_SILENT_GRACE_MS)
      expect(reports).toEqual([])
    })

    it('is quiet once the dispatch completed (worker_done)', async () => {
      const { watch, reports, closeDispatch } = setup()
      startTurn(watch)
      closeDispatch()
      watch.observe(hook(fixtures.stop))
      await vi.advanceTimersByTimeAsync(FINISHED_SILENT_GRACE_MS)
      expect(reports).toEqual([])
    })

    it('is quiet when worker_done lands during the grace', async () => {
      const { watch, reports, closeDispatch } = setup()
      startTurn(watch)
      watch.observe(hook(fixtures.stop))
      closeDispatch()
      await vi.advanceTimersByTimeAsync(FINISHED_SILENT_GRACE_MS)
      expect(reports).toEqual([])
    })

    it('treats a message the worker sent this turn as a deliberate rest', async () => {
      const { watch, reports, sendRestMessage } = setup()
      startTurn(watch)
      await vi.advanceTimersByTimeAsync(1_000)
      sendRestMessage()
      watch.observe(hook(fixtures.stop))
      await vi.advanceTimersByTimeAsync(FINISHED_SILENT_GRACE_MS)
      expect(reports).toEqual([])
    })

    it('defers to the next Stop while background tasks run', async () => {
      const { watch, reports } = setup()
      startTurn(watch)
      watch.observe(hook(fixtures.stopWithBackgroundTask))
      await vi.advanceTimersByTimeAsync(FINISHED_SILENT_GRACE_MS)
      expect(reports).toEqual([])

      // The task-notification turn ends with no task left: now it counts.
      vi.setSystemTime(new Date('2026-12-18T04:01:00.000Z'))
      watch.observe(hook(fixtures.userPromptSubmitTaskNotification))
      watch.observe(hook(fixtures.stop))
      await vi.advanceTimersByTimeAsync(FINISHED_SILENT_GRACE_MS)
      expect(reports).toEqual([
        expect.objectContaining({ kind: 'finished-silent', turnKey: '2026-12-18T04:01:00.000Z' })
      ])
    })

    it('honours is_interrupt when a build sends it', async () => {
      const { watch, reports } = setup()
      startTurn(watch)
      watch.observe(hook({ ...fixtures.stop, is_interrupt: true }))
      await vi.advanceTimersByTimeAsync(FINISHED_SILENT_GRACE_MS)
      expect(reports).toEqual([])
    })

    it('does not report when the main session is unknown', async () => {
      const { watch, reports, setMainSession } = setup()
      setMainSession(null)
      startTurn(watch)
      watch.observe(hook(fixtures.stop))
      await vi.advanceTimersByTimeAsync(FINISHED_SILENT_GRACE_MS)
      expect(reports).toEqual([])
    })

    it('does not report a turn whose start it never saw', async () => {
      const { watch, reports } = setup()
      watch.observe(hook(fixtures.stop))
      await vi.advanceTimersByTimeAsync(FINISHED_SILENT_GRACE_MS)
      expect(reports).toEqual([])
    })

    it("ignores another session's Stop and keeps judging the main turn", async () => {
      const { watch, reports } = setup()
      startTurn(watch)
      watch.observe(hook(fixtures.userPromptSubmit, { sessionId: 'nested-session' }))
      watch.observe(hook(fixtures.stop, { sessionId: 'nested-session' }))
      await vi.advanceTimersByTimeAsync(FINISHED_SILENT_GRACE_MS)
      expect(reports).toEqual([])

      watch.observe(hook(fixtures.stop))
      await vi.advanceTimersByTimeAsync(FINISHED_SILENT_GRACE_MS)
      expect(reports.map((report) => report.kind)).toEqual(['finished-silent'])
    })

    it('is cancelled by any later hook from the pane, whichever session sent it', async () => {
      const { watch, reports } = setup()
      startTurn(watch)
      watch.observe(hook(fixtures.stop))
      // Why: a nested claude -p can end first; the main session's tool hooks show the pane is still busy.
      watch.observe(hook(fixtures.preToolUseBash, { sessionId: 'another-session' }))
      await vi.advanceTimersByTimeAsync(FINISHED_SILENT_GRACE_MS)
      expect(reports).toEqual([])
    })

    it('ignores SubagentStop', async () => {
      const { watch, reports } = setup()
      startTurn(watch)
      watch.observe(hook(fixtures.subagentStopAfterStop))
      await vi.advanceTimersByTimeAsync(FINISHED_SILENT_GRACE_MS)
      expect(reports).toEqual([])
    })
  })

  describe('waiting-human', () => {
    it('reports a question card left unanswered for 60 seconds, keyed by its tool call', async () => {
      const { watch, reports } = setup()
      startTurn(watch)
      watch.observe(hook(fixtures.preToolUseAskUserQuestion))
      watch.observe(hook(fixtures.permissionRequestAskUserQuestion))
      await vi.advanceTimersByTimeAsync(WAITING_HUMAN_AFTER_MS - 1)
      expect(reports).toEqual([])
      await vi.advanceTimersByTimeAsync(1)
      expect(reports).toEqual([
        expect.objectContaining({
          kind: 'waiting-human',
          dispatch: DISPATCH,
          turnKey: 'toolu_01GHfhjnTuPAtmrZE1ZuSSjZ',
          toolName: 'AskUserQuestion',
          toolUseId: 'toolu_01GHfhjnTuPAtmrZE1ZuSSjZ',
          toolInputPreview: expect.stringContaining('Do you prefer tea or coffee?')
        })
      ])
      expect(reports[0].permissionRequestId).toBeUndefined()
    })

    it('takes the tool call id of a permission prompt from the PreToolUse before it', async () => {
      const { watch, reports } = setup()
      startTurn(watch)
      watch.observe(hook(fixtures.preToolUseBash))
      watch.observe(hook(fixtures.permissionRequestBash))
      await vi.advanceTimersByTimeAsync(WAITING_HUMAN_AFTER_MS)
      expect(reports).toEqual([
        expect.objectContaining({
          kind: 'waiting-human',
          toolName: 'Bash',
          turnKey: 'toolu_01D8J93D1Tgjq8bwqYobGsYM',
          toolUseId: 'toolu_01D8J93D1Tgjq8bwqYobGsYM'
        })
      ])
    })

    it('falls back to the wait start time when no tool call id is known', async () => {
      const { watch, reports } = setup()
      startTurn(watch)
      watch.observe(hook(fixtures.permissionRequestBash))
      await vi.advanceTimersByTimeAsync(WAITING_HUMAN_AFTER_MS)
      expect(reports).toEqual([
        expect.objectContaining({ kind: 'waiting-human', turnKey: 'wait-2026-12-18T04:00:00.000Z' })
      ])
      expect(reports[0].toolUseId).toBeUndefined()
    })

    it('stays quiet when the prompt is answered within 60 seconds', async () => {
      const { watch, reports } = setup()
      startTurn(watch)
      watch.observe(hook(fixtures.preToolUseAskUserQuestion))
      watch.observe(hook(fixtures.permissionRequestAskUserQuestion))
      await vi.advanceTimersByTimeAsync(10_000)
      watch.observe(
        hook({
          ...fixtures.preToolUseAskUserQuestion,
          hook_event_name: 'PostToolUse'
        })
      )
      await vi.advanceTimersByTimeAsync(WAITING_HUMAN_AFTER_MS)
      expect(reports.filter((report) => report.kind === 'waiting-human')).toEqual([])
    })

    it('stays quiet when the human denied or pressed Esc (no hook, only the transcript knows)', async () => {
      const { watch, reports, resolveToolCall, resolvedCalls } = setup()
      startTurn(watch)
      watch.observe(hook(fixtures.preToolUseBash))
      watch.observe(hook(fixtures.permissionRequestBash))
      resolveToolCall('toolu_01D8J93D1Tgjq8bwqYobGsYM')
      await vi.advanceTimersByTimeAsync(WAITING_HUMAN_AFTER_MS)
      expect(resolvedCalls).toEqual([
        {
          toolUseId: 'toolu_01D8J93D1Tgjq8bwqYobGsYM',
          since: Date.parse('2026-12-18T04:00:00.000Z')
        }
      ])
      expect(reports).toEqual([])
    })

    it('reports once per wait', async () => {
      const { watch, reports } = setup()
      startTurn(watch)
      watch.observe(hook(fixtures.preToolUseAskUserQuestion))
      watch.observe(hook(fixtures.permissionRequestAskUserQuestion))
      watch.observe(hook({ ...fixtures.notificationPermissionPrompt }))
      await vi.advanceTimersByTimeAsync(WAITING_HUMAN_AFTER_MS * 3)
      expect(reports.map((report) => report.kind)).toEqual(['waiting-human'])
    })

    it('does not report when the main session is unknown', async () => {
      const { watch, reports, setMainSession } = setup()
      setMainSession(null)
      startTurn(watch)
      watch.observe(hook(fixtures.preToolUseAskUserQuestion))
      await vi.advanceTimersByTimeAsync(WAITING_HUMAN_AFTER_MS)
      expect(reports).toEqual([])
    })

    it("ignores another session's permission prompt", async () => {
      const { watch, reports } = setup()
      startTurn(watch)
      watch.observe(hook(fixtures.permissionRequestBash, { sessionId: 'nested-session' }))
      await vi.advanceTimersByTimeAsync(WAITING_HUMAN_AFTER_MS)
      expect(reports).toEqual([])
    })

    it('does not report once the dispatch closed while waiting', async () => {
      const { watch, reports, closeDispatch } = setup()
      startTurn(watch)
      watch.observe(hook(fixtures.permissionRequestBash))
      closeDispatch()
      await vi.advanceTimersByTimeAsync(WAITING_HUMAN_AFTER_MS)
      expect(reports).toEqual([])
    })

    it('keeps a waiting pane from also reporting finished-silent', async () => {
      const { watch, reports } = setup()
      startTurn(watch)
      watch.observe(hook(fixtures.preToolUseBash))
      watch.observe(hook(fixtures.permissionRequestBash))
      await vi.advanceTimersByTimeAsync(FINISHED_SILENT_GRACE_MS)
      expect(reports).toEqual([])
    })
  })

  describe('exited and lost', () => {
    it('reports an exit once per dispatch and drops pending judgements', async () => {
      const { watch, reports } = setup()
      startTurn(watch)
      watch.observe(hook(fixtures.stop))
      watch.observeExit(DISPATCH, 137)
      await vi.advanceTimersByTimeAsync(FINISHED_SILENT_GRACE_MS)
      expect(reports).toEqual([
        expect.objectContaining({
          kind: 'exited',
          dispatch: DISPATCH,
          turnKey: 'exit',
          exitCode: 137
        })
      ])
    })

    it('reports a worker lost across an app restart', () => {
      const { watch, reports } = setup()
      watch.observeLost(DISPATCH)
      expect(reports).toEqual([
        expect.objectContaining({ kind: 'lost', dispatch: DISPATCH, turnKey: 'restart' })
      ])
    })
  })

  describe('held permission prompt (59 PR-5)', () => {
    it('leaves a prompt Orca held (and reported at once) out of the 60s rule', async () => {
      const held: { toolUseId: string | null; since: number }[] = []
      const { watch, reports } = setup({
        wasPermissionHeld: (_paneKey, toolUseId, since) => {
          held.push({ toolUseId, since })
          return true
        }
      })
      startTurn(watch)
      watch.observe(hook(fixtures.preToolUseBash))
      watch.observe(hook(fixtures.permissionRequestBash))
      await vi.advanceTimersByTimeAsync(WAITING_HUMAN_AFTER_MS)
      expect(reports).toEqual([])
      expect(held).toEqual([
        { toolUseId: 'toolu_01D8J93D1Tgjq8bwqYobGsYM', since: Date.now() - WAITING_HUMAN_AFTER_MS }
      ])
    })

    it('still reports a prompt Orca did not hold', async () => {
      const { watch, reports } = setup({ wasPermissionHeld: () => false })
      startTurn(watch)
      watch.observe(hook(fixtures.preToolUseBash))
      watch.observe(hook(fixtures.permissionRequestBash))
      await vi.advanceTimersByTimeAsync(WAITING_HUMAN_AFTER_MS)
      expect(reports).toEqual([expect.objectContaining({ kind: 'waiting-human' })])
    })
  })
})
