/** One hibernated pane to resume instead of the whole worktree, optionally with its first prompt. */
export type SleepingAgentWakeTarget = {
  paneKey: string
  /** Why: Claude submits a `--resume <id> '<prompt>'` argument as a real user message, so orchestration messages reach a slept agent without terminal typing. */
  prompt?: string
}
