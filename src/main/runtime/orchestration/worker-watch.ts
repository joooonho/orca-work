import type { ClaudeHookWatchFields } from '../../agent-hooks/hook-body-fields'
import type { WatchedDispatch, WorkerReport } from './worker-report'

// Why (59 §3.2): long enough for a waiter-woken follow-up turn to start and cancel the judgement.
export const FINISHED_SILENT_GRACE_MS = 20_000
// Why (59 §3.3): a human beside the worker gets a minute to answer before the coordinator hears of it.
export const WAITING_HUMAN_AFTER_MS = 60_000

/** A main-agent Claude hook as the hook server hands it to the runtime. */
export type WorkerHookEvent = {
  paneKey: string
  hookEventName: string
  transcriptPath?: string | null
  /** Set for a subagent's hook; those are never judged. */
  agentId?: string | null
} & Partial<ClaudeHookWatchFields>

export type WorkerWatchDeps = {
  now: () => number
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void
  /** The open dispatch assigned to this pane, if any. */
  findOpenDispatch: (paneKey: string) => WatchedDispatch | null
  /** The session whose waiter hook registered the pane; null when unknown. */
  mainSessionId: (paneKey: string) => string | null
  /** Whether the worker sent a status/escalation/decision gate (a deliberate rest) at or after `since`. */
  hasRestMessageSince: (dispatch: WatchedDispatch, since: number) => boolean
  /** Whether the transcript already records the tool call as answered, denied or interrupted. */
  isToolCallResolved: (paneKey: string, toolUseId: string | null, since: number) => Promise<boolean>
  /** Whether Orca held this prompt for the coordinator, which was told at once (PR-5). */
  wasPermissionHeld?: (paneKey: string, toolUseId: string | null, since: number) => boolean
  report: (report: WorkerReport) => void
  log?: (message: string) => void
}

type PendingSilent = { turnStartedAt: number; timer: ReturnType<typeof setTimeout> }
type Waiting = {
  startedAt: number
  toolName: string | null
  toolUseId: string | null
  toolInputPreview: string | null
  timer: ReturnType<typeof setTimeout>
}
type PaneState = {
  turnStartedAt: number | null
  lastToolCall: { toolName: string; toolUseId: string } | null
  pendingSilent: PendingSilent | null
  waiting: Waiting | null
}

// Why: these fire after (or beside) a Stop without meaning the main session is busy again.
const PASSIVE_EVENTS = new Set(['SubagentStart', 'SubagentStop', 'TeammateIdle', 'Notification'])

const RESET_TIME_PATTERN = /\bresets?\s+(?:at\s+)?([^·\n]+?)\s*$/i

function readResetTime(message: string | null | undefined): string | undefined {
  if (!message) {
    return undefined
  }
  const match = RESET_TIME_PATTERN.exec(message.trim())
  return match?.[1]?.trim() || undefined
}

/**
 * Turns a dispatched Claude worker's hooks into `[Orca]` reports: it errored, it ended a
 * turn without reporting, it waits on a human, it exited or it was lost. Rules only; the
 * runtime supplies the dispatch, the session, the transcript and the mailbox.
 */
export class WorkerWatch {
  private readonly panes = new Map<string, PaneState>()
  private readonly setTimer: NonNullable<WorkerWatchDeps['setTimer']>
  private readonly clearTimer: NonNullable<WorkerWatchDeps['clearTimer']>

  constructor(private readonly deps: WorkerWatchDeps) {
    this.setTimer =
      deps.setTimer ??
      ((callback, ms) => {
        const timer = setTimeout(callback, ms)
        timer.unref?.()
        return timer
      })
    this.clearTimer = deps.clearTimer ?? ((timer) => clearTimeout(timer))
  }

  observe(event: WorkerHookEvent): void {
    if (event.agentId) {
      return
    }
    const name = event.hookEventName
    const existing = this.panes.get(event.paneKey)
    // Why: any later hook (even from a nested session) shows the pane is busy, so the Stop wasn't the end.
    if (existing?.pendingSilent && !PASSIVE_EVENTS.has(name)) {
      this.cancelSilent(existing)
    }
    const mainSession = this.deps.mainSessionId(event.paneKey)
    const fromOtherSession = Boolean(
      mainSession && event.sessionId && event.sessionId !== mainSession
    )
    if (fromOtherSession) {
      return
    }
    const dispatch = this.deps.findOpenDispatch(event.paneKey)
    if (!dispatch) {
      if (existing) {
        this.forgetPane(event.paneKey)
      }
      return
    }
    const state = existing ?? this.createState(event.paneKey)
    switch (name) {
      case 'UserPromptSubmit':
        state.turnStartedAt = this.deps.now()
        state.lastToolCall = null
        this.endWait(state)
        return
      case 'PreToolUse':
        if (event.toolName && event.toolUseId) {
          state.lastToolCall = { toolName: event.toolName, toolUseId: event.toolUseId }
        }
        if (state.waiting && state.waiting.toolUseId !== event.toolUseId) {
          this.endWait(state)
        }
        if (event.toolName === 'AskUserQuestion') {
          this.startWait(event, state, mainSession)
        }
        return
      case 'PermissionRequest':
        this.startWait(event, state, mainSession)
        return
      case 'PostToolUse':
      case 'PostToolUseFailure':
        this.endWait(state)
        return
      case 'StopFailure':
        this.endWait(state)
        this.deps.report({
          kind: 'errored',
          dispatch,
          turnKey: this.turnKey(state),
          error: event.error ?? 'unknown',
          ...(event.lastAssistantMessage
            ? { lastAssistantMessage: event.lastAssistantMessage }
            : {}),
          ...(event.error === 'rate_limit' && readResetTime(event.lastAssistantMessage)
            ? { resetsAt: readResetTime(event.lastAssistantMessage) }
            : {})
        })
        return
      case 'Stop':
        this.endWait(state)
        this.judgeStop(event, state, dispatch, mainSession)
        break
      default:
        break
    }
  }

  /** The worker's PTY exited (not slept, not app quit); the runtime closes the dispatch. */
  observeExit(dispatch: WatchedDispatch, exitCode: number): void {
    this.forgetPane(dispatch.workerPaneKey)
    this.deps.report({ kind: 'exited', dispatch, turnKey: 'exit', exitCode })
  }

  /** Startup found the worker's process gone while the app was closed. */
  observeLost(dispatch: WatchedDispatch): void {
    this.forgetPane(dispatch.workerPaneKey)
    this.deps.report({ kind: 'lost', dispatch, turnKey: 'restart' })
  }

  forgetPane(paneKey: string): void {
    const state = this.panes.get(paneKey)
    if (!state) {
      return
    }
    this.cancelSilent(state)
    this.endWait(state)
    this.panes.delete(paneKey)
  }

  dispose(): void {
    // Why: deleting the current entry is safe while iterating a Map.
    for (const paneKey of this.panes.keys()) {
      this.forgetPane(paneKey)
    }
  }

  private createState(paneKey: string): PaneState {
    const state: PaneState = {
      turnStartedAt: null,
      lastToolCall: null,
      pendingSilent: null,
      waiting: null
    }
    this.panes.set(paneKey, state)
    return state
  }

  private turnKey(state: PaneState): string {
    return new Date(state.turnStartedAt ?? this.deps.now()).toISOString()
  }

  private judgeStop(
    event: WorkerHookEvent,
    state: PaneState,
    dispatch: WatchedDispatch,
    mainSession: string | null
  ): void {
    // Why (principle 4): without the main session or the turn start, a quiet turn is ambiguous.
    if (!mainSession || state.turnStartedAt === null || event.isInterrupt) {
      return
    }
    if ((event.backgroundTaskCount ?? 0) > 0) {
      // The task-notification turn that follows ends with its own Stop.
      return
    }
    const turnStartedAt = state.turnStartedAt
    if (this.deps.hasRestMessageSince(dispatch, turnStartedAt)) {
      return
    }
    const lastAssistantMessage = event.lastAssistantMessage ?? undefined
    const pending: PendingSilent = {
      turnStartedAt,
      timer: this.setTimer(() => {
        if (state.pendingSilent !== pending) {
          return
        }
        state.pendingSilent = null
        const current = this.deps.findOpenDispatch(dispatch.workerPaneKey)
        if (
          current?.dispatchId !== dispatch.dispatchId ||
          state.turnStartedAt !== turnStartedAt ||
          this.deps.hasRestMessageSince(dispatch, turnStartedAt)
        ) {
          return
        }
        this.deps.report({
          kind: 'finished-silent',
          dispatch,
          turnKey: new Date(turnStartedAt).toISOString(),
          ...(lastAssistantMessage ? { lastAssistantMessage } : {})
        })
      }, FINISHED_SILENT_GRACE_MS)
    }
    this.cancelSilent(state)
    state.pendingSilent = pending
  }

  private startWait(event: WorkerHookEvent, state: PaneState, mainSession: string | null): void {
    // Why (principle 4): an unknown main session could be a nested run's prompt.
    if (!mainSession) {
      return
    }
    const toolName = event.toolName ?? null
    // Why: 2.1.352 PermissionRequest has no tool_use_id; the PreToolUse just before names the call.
    const toolUseId =
      event.toolUseId ??
      (state.lastToolCall && state.lastToolCall.toolName === toolName
        ? state.lastToolCall.toolUseId
        : null)
    if (state.waiting && (state.waiting.toolUseId === toolUseId || !toolUseId)) {
      return
    }
    this.endWait(state)
    this.cancelSilent(state)
    const startedAt = this.deps.now()
    const waiting: Waiting = {
      startedAt,
      toolName,
      toolUseId,
      toolInputPreview: event.toolInputPreview ?? null,
      timer: this.setTimer(() => {
        void this.fireWait(event.paneKey, state, waiting)
      }, WAITING_HUMAN_AFTER_MS)
    }
    state.waiting = waiting
  }

  private async fireWait(paneKey: string, state: PaneState, waiting: Waiting): Promise<void> {
    if (state.waiting !== waiting) {
      return
    }
    const dispatch = this.deps.findOpenDispatch(paneKey)
    if (!dispatch) {
      return
    }
    // Why: denying or pressing Esc sends no hook in 2.1.352; only the transcript's tool_result shows it.
    let resolved = false
    try {
      resolved = await this.deps.isToolCallResolved(paneKey, waiting.toolUseId, waiting.startedAt)
    } catch (err) {
      this.deps.log?.(`[worker-watch] could not read the transcript of ${paneKey}: ${String(err)}`)
    }
    if (
      resolved ||
      state.waiting !== waiting ||
      this.deps.wasPermissionHeld?.(paneKey, waiting.toolUseId, waiting.startedAt)
    ) {
      return
    }
    this.deps.report({
      kind: 'waiting-human',
      dispatch,
      turnKey: waiting.toolUseId ?? `wait-${new Date(waiting.startedAt).toISOString()}`,
      ...(waiting.toolName ? { toolName: waiting.toolName } : {}),
      ...(waiting.toolUseId ? { toolUseId: waiting.toolUseId } : {}),
      ...(waiting.toolInputPreview ? { toolInputPreview: waiting.toolInputPreview } : {})
    })
  }

  private endWait(state: PaneState): void {
    if (state.waiting) {
      this.clearTimer(state.waiting.timer)
      state.waiting = null
    }
  }

  private cancelSilent(state: PaneState): void {
    if (state.pendingSilent) {
      this.clearTimer(state.pendingSilent.timer)
      state.pendingSilent = null
    }
  }
}
