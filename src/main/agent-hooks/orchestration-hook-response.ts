import { readHookBodyToolUseId, readHookBodyTranscriptPath } from './hook-body-fields'

// Why: Claude Code reads a PostToolUse/UserPromptSubmit hook's stdout JSON as
// extra context. Riding orchestration messages on that response reaches a busy
// agent between tool calls without typing into its prompt, which a human may be
// editing. Stop is deliberately absent: a Stop block shows the whole banner as
// "Stop hook reported a problem" and is capped at 8 in a row; after the turn
// ends, push-on-idle (terminal) delivery still carries the message.
export const ORCHESTRATION_HOOK_DELIVERY_EVENTS = ['PostToolUse', 'UserPromptSubmit'] as const

export type OrchestrationHookDeliveryEvent = (typeof ORCHESTRATION_HOOK_DELIVERY_EVENTS)[number]

// Why: only managed scripts that actually print the response send this form
// field; an older script (or OpenClaude's) discards the body, so stamping
// delivered_at for it would silently drop the push.
export const ORCHESTRATION_HOOK_DELIVERY_FIELD = 'orcaDelivery'

export type OrchestrationHookDeliveryRequest = {
  paneKey: string
  hookEventName: OrchestrationHookDeliveryEvent
  /** This hook's tool call, so a cancellation of it can be told from another hook's (59 §3.1). */
  toolUseId?: string | null
  /** This session's transcript, where Claude records whether the reply reached it. */
  transcriptPath?: string | null
}

export type OrchestrationHookDelivery = {
  /** Injection banner (same text the terminal path types) for the matched messages. */
  banner: string
}

export type OrchestrationHookDeliveryProvider = (
  request: OrchestrationHookDeliveryRequest
) => OrchestrationHookDelivery | null

export type OrchestrationHookResponse = {
  body: string
}

function isDeliveryEvent(value: unknown): value is OrchestrationHookDeliveryEvent {
  return (ORCHESTRATION_HOOK_DELIVERY_EVENTS as readonly unknown[]).includes(value)
}

function hasDeliveryOptIn(body: unknown): boolean {
  return (
    typeof body === 'object' &&
    body !== null &&
    (body as Record<string, unknown>)[ORCHESTRATION_HOOK_DELIVERY_FIELD] === '1'
  )
}

export function buildOrchestrationHookOutput(
  hookEventName: OrchestrationHookDeliveryEvent,
  banner: string
): Record<string, unknown> {
  return { hookSpecificOutput: { hookEventName, additionalContext: banner } }
}

export function resolveOrchestrationHookResponse(args: {
  source: string
  body: unknown
  normalized: { paneKey: string; hookEventName?: string; toolAgentId?: string } | null
  provider: OrchestrationHookDeliveryProvider | null
}): OrchestrationHookResponse | null {
  const { source, body, normalized, provider } = args
  if (!provider || source !== 'claude' || !normalized || !hasDeliveryOptIn(body)) {
    return null
  }
  const hookEventName = normalized.hookEventName
  if (!isDeliveryEvent(hookEventName)) {
    return null
  }
  // Why: a subagent's PostToolUse context lands in the child's transcript, not the lead's, so the lead would never see the message.
  if (normalized.toolAgentId) {
    return null
  }
  let delivery: OrchestrationHookDelivery | null
  try {
    delivery = provider({
      paneKey: normalized.paneKey,
      hookEventName,
      toolUseId: readHookBodyToolUseId(body),
      transcriptPath: readHookBodyTranscriptPath(body)
    })
  } catch (err) {
    console.error('[agent-hooks] orchestration hook delivery failed', err)
    return null
  }
  if (!delivery || !delivery.banner) {
    return null
  }
  return { body: JSON.stringify(buildOrchestrationHookOutput(hookEventName, delivery.banner)) }
}
