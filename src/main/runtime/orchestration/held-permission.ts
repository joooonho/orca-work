import type { OrchestrationPermissionAnswers } from '../../../shared/types'
import type { WatchedDispatch, WorkerReport } from './worker-report'

/** A worker's permission prompt Orca holds open for the dispatch's coordinator (59 PR-5). */
export type HeldPermission = {
  id: string
  dispatch: WatchedDispatch
  coordinator: string
  paneKey: string
  sessionId: string
  toolName: string | null
  toolUseId: string | null
  toolInputPreview: string | null
  heldAt: number
  expiresAt: number
  mode: OrchestrationPermissionAnswers
}

/** How a held request ended: the coordinator answered, or it went back to the human. */
export type PermissionHoldOutcome =
  | 'allowed'
  | 'denied'
  | 'human-answered'
  | 'hook-gone'
  | 'expired'
  | 'app-closing'

export type PermissionAnswerResult =
  | { status: 'applied'; requestId: string; decision: 'allow' | 'deny' }
  | { status: 'already-resolved'; requestId: string; outcome: PermissionHoldOutcome }
  | { status: 'expired'; requestId: string }
  | { status: 'no-request' }

export type PermissionAnswerErrorCode =
  | 'answers-off'
  | 'allow-disabled'
  | 'missing-reason'
  | 'unknown-dispatch'
  | 'not-coordinator'
  | 'ambiguous-request'

export class PermissionAnswerError extends Error {
  constructor(
    readonly code: PermissionAnswerErrorCode,
    message: string
  ) {
    super(message)
    this.name = 'PermissionAnswerError'
  }
}

/** The `waiting-human` report a hold files at once, so the coordinator can answer in time (59 PR-5 Q2). */
export function heldPermissionReport(hold: HeldPermission): WorkerReport {
  return {
    kind: 'waiting-human',
    dispatch: hold.dispatch,
    // Why: the same key as the 60s wait report, so one prompt is reported once.
    turnKey: hold.toolUseId ?? `perm-${hold.id}`,
    ...(hold.toolName ? { toolName: hold.toolName } : {}),
    ...(hold.toolUseId ? { toolUseId: hold.toolUseId } : {}),
    ...(hold.toolInputPreview ? { toolInputPreview: hold.toolInputPreview } : {}),
    permissionRequestId: hold.id,
    permissionExpiresAt: hold.expiresAt,
    permissionAnswerMode: hold.mode
  }
}
