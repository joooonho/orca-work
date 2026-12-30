/** Route the PermissionRequest hold hook posts to (59 PR-5). Older Orca answers 404 here. */
export const ORCHESTRATION_PERMISSION_PATHNAME = '/orchestration/permission'

// Why (59 PR-5 S-3): in auto mode Claude blocks a fallback prompt (3 classifier denials) or a
// critical-path rm prompt after two minutes, so the whole chain ends before 120s.
export const PERMISSION_HOLD_BUDGET_MS = 110_000
export const PERMISSION_HOLD_SCRIPT_MAX_TIME_SECONDS = 114
export const PERMISSION_HOLD_HOOK_TIMEOUT_SECONDS = 118

/** The only status whose body the script prints; every other outcome exits 0 silently. */
export const PERMISSION_HOLD_DECISION_STATUS = 200
export const PERMISSION_HOLD_NO_DECISION_STATUS = 204

export type PermissionDecision = { behavior: 'allow' } | { behavior: 'deny'; message: string }

/** The hook stdout Claude Code 2.1.352 applies to the one prompt it was raised for. */
export function formatPermissionDecisionOutput(decision: PermissionDecision): string {
  return JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PermissionRequest', decision }
  })
}

export type PermissionHoldRequest = {
  paneKey: string
  sessionId: string | null
  toolName: string | null
  toolInputPreview: string | null
}

export type PermissionHoldChannel = {
  /** Ends the held request: a decision prints it, null leaves Claude's own prompt alone. */
  respond: (decision: PermissionDecision | null) => void
  /** Fires when the hook goes away first (Esc, No, hook timeout, Claude gone). */
  onClose: (callback: () => void) => void
}

export type OrchestrationPermissionListener = {
  /** True when the request is now held; false answers at once with no decision. */
  onPermissionRequest: (request: PermissionHoldRequest, channel: PermissionHoldChannel) => boolean
}

/** Hands a posted PermissionRequest to the runtime, holding the HTTP response until it decides. */
export function servePermissionHold(
  res: {
    readonly writableEnded: boolean
    readonly destroyed: boolean
    writeHead: (status: number, headers?: Record<string, string>) => unknown
    end: (body?: string) => unknown
    on: (event: 'close', callback: () => void) => unknown
  },
  request: PermissionHoldRequest | null,
  listener: OrchestrationPermissionListener | null
): void {
  const answer = (decision: PermissionDecision | null): void => {
    if (res.writableEnded || res.destroyed) {
      return
    }
    if (decision) {
      res.writeHead(PERMISSION_HOLD_DECISION_STATUS, { 'Content-Type': 'application/json' })
      res.end(formatPermissionDecisionOutput(decision))
      return
    }
    res.writeHead(PERMISSION_HOLD_NO_DECISION_STATUS)
    res.end()
  }
  let held = false
  try {
    held = Boolean(
      request &&
      listener?.onPermissionRequest(request, {
        respond: answer,
        onClose: (callback) => {
          res.on('close', callback)
        }
      })
    )
  } catch (err) {
    console.error('[agent-hooks] permission hold listener threw', err)
  }
  if (!held) {
    answer(null)
  }
}
