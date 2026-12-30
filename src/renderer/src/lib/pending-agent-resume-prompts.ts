// Why: main asks to resume one slept pane with its queued orchestration
// messages as the first prompt; whichever wake path ends up spawning that
// pane's `--resume` picks the prompt up here.
const PENDING_RESUME_PROMPT_TTL_MS = 3 * 60_000

const pendingByPaneKey = new Map<string, { prompt: string; stagedAt: number }>()

export function stageAgentResumePrompt(paneKey: string, prompt: string, now = Date.now()): void {
  pendingByPaneKey.set(paneKey, { prompt, stagedAt: now })
}

/** Returns and forgets the pane's prompt. A stale one is dropped: main re-delivers what it never confirmed. */
export function takeAgentResumePrompt(paneKey: string, now = Date.now()): string | undefined {
  const pending = pendingByPaneKey.get(paneKey)
  if (!pending) {
    return undefined
  }
  pendingByPaneKey.delete(paneKey)
  return now - pending.stagedAt <= PENDING_RESUME_PROMPT_TTL_MS ? pending.prompt : undefined
}
