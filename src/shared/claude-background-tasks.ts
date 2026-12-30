/** Upper bound kept on the wire; the planner only needs "any", the number is for display/debug. */
export const CLAUDE_BACKGROUND_TASK_COUNT_MAX = 999

// Why: subagents gate done→working through the roster already, and teammates report
// "running" forever even while idle, so neither may hold a session awake here.
const AGENT_TASK_TYPES: ReadonlySet<string> = new Set(['subagent', 'teammate'])

/**
 * Count the non-agent background tasks (background Bash, Monitor, workflows, MCP
 * tasks, …) a Claude Stop/SubagentStop payload still lists as running.
 * Claude lists only running/pending backgrounded tasks in `background_tasks`;
 * killing the PTY kills them, so a done pane with any left must not hibernate.
 * Returns undefined when the payload has no such field (older Claude builds).
 */
export function countClaudeBackgroundWorkTasks(
  hookPayload: Record<string, unknown>
): number | undefined {
  const raw = hookPayload['background_tasks']
  if (!Array.isArray(raw)) {
    return undefined
  }
  let count = 0
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) {
      continue
    }
    const obj = item as Record<string, unknown>
    if (typeof obj.type !== 'string' || AGENT_TASK_TYPES.has(obj.type)) {
      continue
    }
    if (obj.status !== 'running' && obj.status !== 'pending') {
      continue
    }
    count += 1
    if (count >= CLAUDE_BACKGROUND_TASK_COUNT_MAX) {
      break
    }
  }
  return count
}
