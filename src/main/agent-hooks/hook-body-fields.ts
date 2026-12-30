// Why: dependency-free so the CLI-compiled hook response module can read the same payload fields.
function readHookPayloadString(body: unknown, field: string): string | null {
  if (typeof body !== 'object' || body === null) {
    return null
  }
  const rawPayload = (body as Record<string, unknown>).payload
  let payload: unknown = rawPayload
  if (typeof rawPayload === 'string') {
    try {
      payload = JSON.parse(rawPayload)
    } catch {
      return null
    }
  }
  if (typeof payload !== 'object' || payload === null) {
    return null
  }
  const value = (payload as Record<string, unknown>)[field]
  return typeof value === 'string' && value.length > 0 ? value : null
}

/** The session directory a hook payload reports (Claude/Codex `cwd`), if any. */
export function readHookBodyCwd(body: unknown): string | null {
  return readHookPayloadString(body, 'cwd')
}

/** The submitted prompt of a UserPromptSubmit payload, including an asyncRewake task-notification. */
export function readHookBodyPrompt(body: unknown): string | null {
  return readHookPayloadString(body, 'prompt')
}

/** Where Claude writes this session's transcript (`transcript_path`), if reported. */
export function readHookBodyTranscriptPath(body: unknown): string | null {
  return readHookPayloadString(body, 'transcript_path')
}

/** The tool call a Claude PreToolUse/PostToolUse payload belongs to (`tool_use_id`), if any. */
export function readHookBodyToolUseId(body: unknown): string | null {
  return readHookPayloadString(body, 'tool_use_id')
}

/** The agent session id a hook payload reports (Claude `session_id`), if any. */
export function readHookBodySessionId(body: unknown): string | null {
  return readHookPayloadString(body, 'session_id')
}

function readHookPayloadRecord(body: unknown): Record<string, unknown> | null {
  if (typeof body !== 'object' || body === null) {
    return null
  }
  const rawPayload = (body as Record<string, unknown>).payload
  if (typeof rawPayload === 'string') {
    try {
      const parsed: unknown = JSON.parse(rawPayload)
      return typeof parsed === 'object' && parsed !== null
        ? (parsed as Record<string, unknown>)
        : null
    } catch {
      return null
    }
  }
  return typeof rawPayload === 'object' && rawPayload !== null
    ? (rawPayload as Record<string, unknown>)
    : null
}

// Why: a tool input can be a whole file; the worker report only quotes its start.
const TOOL_INPUT_PREVIEW_MAX_CHARS = 1_000

/** The Claude hook fields the worker watch judges a turn by (verified on Claude Code 2.1.352). */
export type ClaudeHookWatchFields = {
  sessionId: string | null
  /** StopFailure reason, e.g. `rate_limit`, `model_not_found`. */
  error: string | null
  lastAssistantMessage: string | null
  /** Not sent by 2.1.352 (an interrupted turn sends no Stop); honoured if a build sends it. */
  isInterrupt: boolean
  toolName: string | null
  /** PreToolUse/PostToolUse only; 2.1.352 PermissionRequest carries none. */
  toolUseId: string | null
  toolInputPreview: string | null
  /** Stop's `background_tasks` still running; null when the payload has no list. */
  backgroundTaskCount: number | null
}

export function readClaudeHookWatchFields(body: unknown): ClaudeHookWatchFields {
  const payload = readHookPayloadRecord(body)
  const text = (field: string): string | null => {
    const value = payload?.[field]
    return typeof value === 'string' && value.length > 0 ? value : null
  }
  const toolInput = payload?.tool_input
  let toolInputPreview: string | null = null
  if (toolInput !== undefined && toolInput !== null) {
    const serialized = typeof toolInput === 'string' ? toolInput : JSON.stringify(toolInput)
    toolInputPreview = serialized ? serialized.slice(0, TOOL_INPUT_PREVIEW_MAX_CHARS) : null
  }
  const tasks = payload?.background_tasks
  return {
    sessionId: text('session_id'),
    error: text('error'),
    lastAssistantMessage: text('last_assistant_message'),
    isInterrupt: payload?.is_interrupt === true,
    toolName: text('tool_name'),
    toolUseId: text('tool_use_id'),
    toolInputPreview,
    backgroundTaskCount: Array.isArray(tasks)
      ? tasks.filter(
          (task) =>
            typeof task === 'object' &&
            task !== null &&
            (task as Record<string, unknown>).status === 'running'
        ).length
      : null
  }
}
