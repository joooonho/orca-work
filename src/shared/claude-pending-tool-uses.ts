/** A Claude PreToolUse whose PostToolUse has not arrived yet. */
export type ClaudePendingToolUse = {
  toolUseId: string
  agentId?: string
  agentType?: string
  toolName?: string
  /** Raw tool_input JSON, compared only for an exact match. */
  toolInputJson?: string
}

// Why: a denied tool never gets its PostToolUse; cap the list so a long turn of refusals can't grow it unbounded.
const MAX_PENDING_TOOL_USES_PER_PANE = 32

function readNonEmptyString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key]
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

function stringifyToolInput(toolInput: unknown): string | undefined {
  if (toolInput === undefined) {
    return undefined
  }
  try {
    return JSON.stringify(toolInput)
  } catch {
    return undefined
  }
}

function sameAgentAndTool(entry: ClaudePendingToolUse, other: ClaudePendingToolUse): boolean {
  return (
    entry.agentId === other.agentId &&
    entry.agentType === other.agentType &&
    entry.toolName === other.toolName
  )
}

function resolvePermissionToolUseId(
  pending: readonly ClaudePendingToolUse[],
  request: ClaudePendingToolUse
): string | undefined {
  const candidates = pending.filter((entry) => sameAgentAndTool(entry, request))
  const exact = candidates.filter(
    (entry) => entry.toolInputJson !== undefined && entry.toolInputJson === request.toolInputJson
  )
  if (exact.length === 1) {
    return exact[0].toolUseId
  }
  if (exact.length > 1) {
    return undefined
  }
  // Why: a PreToolUse hook (e.g. rtk's updatedInput) can rewrite the input the
  // permission prompt shows, so the only unfinished call of this tool is still
  // the one being approved. Two or more candidates stay ambiguous on purpose.
  return candidates.length === 1 ? candidates[0].toolUseId : undefined
}

/**
 * Tracks unfinished Claude tool calls per pane and, for a PermissionRequest
 * (which Claude sends without tool_use_id), returns the id of the call it is
 * asking about. Kept apart from the status cache because a sticky permission
 * wait overwrites that cache's "previous" entry.
 */
export function trackClaudePendingToolUse(
  pendingByPaneKey: Map<string, ClaudePendingToolUse[]>,
  paneKey: string,
  eventName: unknown,
  hookPayload: Record<string, unknown>
): string | undefined {
  const agentId = readNonEmptyString(hookPayload, 'agent_id')
  const toolUseId = readNonEmptyString(hookPayload, 'tool_use_id')
  if (
    eventName === 'UserPromptSubmit' ||
    ((eventName === 'Stop' || eventName === 'StopFailure') && !agentId)
  ) {
    pendingByPaneKey.delete(paneKey)
    return undefined
  }
  const pending = pendingByPaneKey.get(paneKey) ?? []
  if (eventName === 'SubagentStop' && agentId) {
    setPending(
      pendingByPaneKey,
      paneKey,
      pending.filter((entry) => entry.agentId !== agentId)
    )
    return undefined
  }
  if ((eventName === 'PostToolUse' || eventName === 'PostToolUseFailure') && toolUseId) {
    setPending(
      pendingByPaneKey,
      paneKey,
      pending.filter((entry) => entry.toolUseId !== toolUseId)
    )
    return undefined
  }
  const entry: ClaudePendingToolUse = {
    toolUseId: toolUseId ?? '',
    agentId,
    agentType: readNonEmptyString(hookPayload, 'agent_type'),
    toolName: readNonEmptyString(hookPayload, 'tool_name'),
    toolInputJson: stringifyToolInput(hookPayload.tool_input)
  }
  if (eventName === 'PreToolUse' && toolUseId) {
    const next = [...pending.filter((existing) => existing.toolUseId !== toolUseId), entry]
    setPending(pendingByPaneKey, paneKey, next.slice(-MAX_PENDING_TOOL_USES_PER_PANE))
    return undefined
  }
  if (eventName === 'PermissionRequest' && !toolUseId && entry.toolName) {
    return resolvePermissionToolUseId(pending, entry)
  }
  return undefined
}

function setPending(
  pendingByPaneKey: Map<string, ClaudePendingToolUse[]>,
  paneKey: string,
  pending: ClaudePendingToolUse[]
): void {
  if (pending.length === 0) {
    pendingByPaneKey.delete(paneKey)
  } else {
    pendingByPaneKey.set(paneKey, pending)
  }
}
