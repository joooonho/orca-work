import { randomBytes } from 'node:crypto'
import {
  PERMISSION_HOLD_BUDGET_MS,
  type PermissionDecision,
  type PermissionHoldChannel,
  type PermissionHoldRequest
} from '../../agent-hooks/orchestration-permission-hold'
import type { OrchestrationPermissionAnswers } from '../../../shared/types'
import type { WorkerHookEvent } from './worker-watch'
import type { WatchedDispatch } from './worker-report'
import {
  PermissionAnswerError,
  type HeldPermission,
  type PermissionAnswerResult,
  type PermissionHoldOutcome
} from './held-permission'

export {
  heldPermissionReport,
  PermissionAnswerError,
  type HeldPermission,
  type PermissionAnswerResult,
  type PermissionHoldOutcome
} from './held-permission'

export type PermissionCaller = { handle: string | null; paneKey: string | null }

export type PermissionHoldsDeps = {
  now: () => number
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void
  newId?: () => string
  mode: () => OrchestrationPermissionAnswers
  findOpenDispatch: (paneKey: string) => WatchedDispatch | null
  /** The session whose waiter registered the pane; null when unknown. */
  mainSessionId: (paneKey: string) => string | null
  /** Coordinator and worker of a dispatch (open or not), or null for an unknown dispatch. */
  dispatchParties: (
    dispatchId: string
  ) => { coordinator: string | null; worker: string | null } | null
  isToolCallResolved: (paneKey: string, toolUseId: string | null, since: number) => Promise<boolean>
  /** Whether the caller is the coordinator terminal (by handle, or by pane after a remint). */
  isCaller: (caller: PermissionCaller, handle: string) => boolean
  onHeld: (hold: HeldPermission) => void
  log?: (message: string) => void
}

type OpenHold = HeldPermission & {
  channel: PermissionHoldChannel
  timer: ReturnType<typeof setTimeout>
}
type ClosedHold = { hold: HeldPermission; outcome: PermissionHoldOutcome }

const MAX_REMEMBERED_CLOSED = 200
// Why: the hold request and the status hook's PermissionRequest race; match a wait that began just after the hold.
const HELD_WAIT_MATCH_SLACK_MS = 5_000
// Why: these mean Claude moved past the prompt; a held answer would land on nothing.
const TURN_MOVED_ON_EVENTS = new Set(['UserPromptSubmit', 'Stop', 'StopFailure'])

function defaultId(): string {
  return `perm_${randomBytes(6).toString('hex')}`
}

/**
 * Holds a dispatched Claude worker's PermissionRequest hook so its coordinator can answer
 * the prompt, which still shows on the human's screen; the first answer wins.
 */
export class PermissionHolds {
  private readonly open = new Map<string, OpenHold>()
  private readonly closed: ClosedHold[] = []
  // Why: 2.1.352 PermissionRequest has no tool_use_id; the PreToolUse just before names the call.
  private readonly lastToolCall = new Map<string, { toolName: string; toolUseId: string }>()
  private readonly setTimer: NonNullable<PermissionHoldsDeps['setTimer']>
  private readonly clearTimer: NonNullable<PermissionHoldsDeps['clearTimer']>

  constructor(private readonly deps: PermissionHoldsDeps) {
    this.setTimer =
      deps.setTimer ??
      ((callback, ms) => {
        const timer = setTimeout(callback, ms)
        timer.unref?.()
        return timer
      })
    this.clearTimer = deps.clearTimer ?? ((timer) => clearTimeout(timer))
  }

  /** True when the request is held; false leaves the prompt to the human at once. */
  hold(request: PermissionHoldRequest, channel: PermissionHoldChannel): boolean {
    const mode = this.deps.mode()
    if (mode === 'off' || request.toolName === 'AskUserQuestion') {
      return false
    }
    const dispatch = this.deps.findOpenDispatch(request.paneKey)
    const mainSession = this.deps.mainSessionId(request.paneKey)
    // Why (59 §2-5): only the dispatched main session; a nested claude -p is not the worker.
    if (!dispatch || !mainSession || request.sessionId !== mainSession) {
      return false
    }
    const parties = this.deps.dispatchParties(dispatch.dispatchId)
    const coordinator = parties?.coordinator
    if (!coordinator || coordinator === dispatch.workerHandle) {
      return false
    }
    const heldAt = this.deps.now()
    const id = (this.deps.newId ?? defaultId)()
    const hold: OpenHold = {
      id,
      dispatch,
      coordinator,
      paneKey: request.paneKey,
      sessionId: mainSession,
      toolName: request.toolName,
      toolUseId: this.toolUseIdFor(request.paneKey, request.toolName),
      toolInputPreview: request.toolInputPreview,
      heldAt,
      expiresAt: heldAt + PERMISSION_HOLD_BUDGET_MS,
      mode,
      channel,
      timer: this.setTimer(() => this.close(id, 'expired'), PERMISSION_HOLD_BUDGET_MS)
    }
    this.open.set(id, hold)
    // Why (S-2): Esc and No SIGTERM the hook, whose curl then drops the socket.
    channel.onClose(() => this.close(id, 'hook-gone'))
    try {
      this.deps.onHeld(this.snapshot(hold))
    } catch (err) {
      this.deps.log?.(`[permission-holds] reporting ${id} failed: ${String(err)}`)
    }
    return true
  }

  /** Releases a hold once the worker's own hooks show the human answered first. */
  observeHook(event: WorkerHookEvent): void {
    if (event.agentId) {
      return
    }
    if (event.hookEventName === 'PreToolUse' && event.toolName && event.toolUseId) {
      this.lastToolCall.set(event.paneKey, { toolName: event.toolName, toolUseId: event.toolUseId })
    } else if (event.hookEventName === 'UserPromptSubmit') {
      this.lastToolCall.delete(event.paneKey)
    }
    // Why: close() deletes from the map; snapshot the values before iterating.
    for (const hold of Array.from(this.open.values())) {
      if (hold.paneKey !== event.paneKey) {
        continue
      }
      if (event.sessionId && event.sessionId !== hold.sessionId) {
        continue
      }
      const name = event.hookEventName
      const answeredThisCall =
        (name === 'PostToolUse' || name === 'PostToolUseFailure') &&
        (!hold.toolUseId || !event.toolUseId || event.toolUseId === hold.toolUseId)
      if (answeredThisCall || TURN_MOVED_ON_EVENTS.has(name)) {
        this.close(hold.id, 'human-answered')
      }
    }
  }

  async answer(params: {
    dispatchId: string
    requestId?: string | null
    caller: PermissionCaller
    decision: 'allow' | 'deny'
    reason?: string | null
  }): Promise<PermissionAnswerResult> {
    const mode = this.deps.mode()
    if (mode === 'off') {
      throw new PermissionAnswerError(
        'answers-off',
        'Worker permission answers are off (setting orchestrationWorkerPermissionAnswers).'
      )
    }
    if (params.decision === 'allow' && mode === 'deny-only') {
      throw new PermissionAnswerError(
        'allow-disabled',
        'Only --deny is enabled (orchestrationWorkerPermissionAnswers = deny-only). Tell the user instead.'
      )
    }
    const reason = params.reason?.trim() ?? ''
    if (params.decision === 'deny' && !reason) {
      throw new PermissionAnswerError('missing-reason', '--deny needs --reason <text>.')
    }
    const parties = this.deps.dispatchParties(params.dispatchId)
    if (!parties) {
      throw new PermissionAnswerError(
        'unknown-dispatch',
        `Dispatch not found: ${params.dispatchId}`
      )
    }
    this.assertCoordinator(params.caller, parties)

    const candidates = [...this.open.values()].filter(
      (hold) =>
        hold.dispatch.dispatchId === params.dispatchId &&
        (!params.requestId || hold.id === params.requestId)
    )
    if (candidates.length > 1) {
      throw new PermissionAnswerError(
        'ambiguous-request',
        `More than one held request; pass --request <id>: ${candidates.map((hold) => hold.id).join(', ')}`
      )
    }
    const hold = candidates[0]
    if (!hold) {
      return this.lateAnswer(params.dispatchId, params.requestId ?? null)
    }
    // Why: a human Yes can land between the PostToolUse post and this call; the transcript settles it.
    let resolved = false
    try {
      resolved = await this.deps.isToolCallResolved(hold.paneKey, hold.toolUseId, hold.heldAt)
    } catch (err) {
      this.deps.log?.(
        `[permission-holds] could not read the transcript of ${hold.paneKey}: ${String(err)}`
      )
    }
    if (!this.open.has(hold.id)) {
      return this.lateAnswer(params.dispatchId, hold.id)
    }
    if (resolved) {
      this.close(hold.id, 'human-answered')
      return { status: 'already-resolved', requestId: hold.id, outcome: 'human-answered' }
    }
    const decision: PermissionDecision =
      params.decision === 'allow'
        ? { behavior: 'allow' }
        : { behavior: 'deny', message: `Denied by the coordinator: ${reason}` }
    this.close(hold.id, params.decision === 'allow' ? 'allowed' : 'denied', decision)
    return { status: 'applied', requestId: hold.id, decision: params.decision }
  }

  /** Whether a prompt on this pane was held (open or closed): the wait it raised was already reported. */
  wasHeld(paneKey: string, toolUseId: string | null, since: number): boolean {
    const matches = (hold: HeldPermission): boolean =>
      hold.paneKey === paneKey &&
      (toolUseId && hold.toolUseId
        ? hold.toolUseId === toolUseId
        : hold.heldAt >= since - HELD_WAIT_MATCH_SLACK_MS)
    for (const hold of this.open.values()) {
      if (matches(hold)) {
        return true
      }
    }
    return this.closed.some(({ hold }) => matches(hold))
  }

  /** The newest open hold for a pane, if any. */
  openFor(paneKey: string): HeldPermission | null {
    let latest: OpenHold | null = null
    for (const hold of this.open.values()) {
      if (hold.paneKey === paneKey && (!latest || hold.heldAt >= latest.heldAt)) {
        latest = hold
      }
    }
    return latest ? this.snapshot(latest) : null
  }

  dispose(): void {
    for (const id of Array.from(this.open.keys())) {
      this.close(id, 'app-closing')
    }
  }

  private toolUseIdFor(paneKey: string, toolName: string | null): string | null {
    const last = this.lastToolCall.get(paneKey)
    return last && toolName && last.toolName === toolName ? last.toolUseId : null
  }

  private assertCoordinator(
    caller: PermissionCaller,
    parties: { coordinator: string | null; worker: string | null }
  ): void {
    const isWorker = parties.worker !== null && this.deps.isCaller(caller, parties.worker)
    const isCoordinator =
      parties.coordinator !== null && this.deps.isCaller(caller, parties.coordinator)
    if (isWorker || !isCoordinator) {
      throw new PermissionAnswerError(
        'not-coordinator',
        `Only this dispatch's coordinator (${parties.coordinator ?? 'unknown'}) can answer its worker's permission requests.`
      )
    }
  }

  private lateAnswer(dispatchId: string, requestId: string | null): PermissionAnswerResult {
    for (let index = this.closed.length - 1; index >= 0; index -= 1) {
      const { hold, outcome } = this.closed[index]!
      if (hold.dispatch.dispatchId !== dispatchId || (requestId && hold.id !== requestId)) {
        continue
      }
      return outcome === 'expired'
        ? { status: 'expired', requestId: hold.id }
        : { status: 'already-resolved', requestId: hold.id, outcome }
    }
    return { status: 'no-request' }
  }

  private close(id: string, outcome: PermissionHoldOutcome, decision?: PermissionDecision): void {
    const hold = this.open.get(id)
    if (!hold) {
      return
    }
    this.open.delete(id)
    this.clearTimer(hold.timer)
    try {
      hold.channel.respond(decision ?? null)
    } catch (err) {
      this.deps.log?.(`[permission-holds] answering ${id} failed: ${String(err)}`)
    }
    this.closed.push({ hold: this.snapshot(hold), outcome })
    if (this.closed.length > MAX_REMEMBERED_CLOSED) {
      this.closed.shift()
    }
  }

  private snapshot(hold: OpenHold): HeldPermission {
    const { channel: _channel, timer: _timer, ...rest } = hold
    return rest
  }
}
