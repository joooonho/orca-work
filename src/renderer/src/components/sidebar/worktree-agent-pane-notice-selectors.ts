import { isPassiveCompletedHibernationEvidence } from '@/lib/sleeping-agent-pane-ownership'
import type { AppState } from '@/store/types'
import type { SleepingAgentSessionRecord } from '../../../../shared/agent-session-resume'

type PaneNoticeState = Pick<
  AppState,
  'tabsByWorktree' | 'paneForegroundAgentByPaneKey' | 'heldOrchestrationMessagesByPaneKey'
>

const EMPTY_RECORD = {}

function worktreeTabPrefixes(state: PaneNoticeState, worktreeId: string): string[] {
  return (state.tabsByWorktree[worktreeId] ?? []).map((tab) => `${tab.id}:`)
}

function belongsToWorktree(paneKey: string, prefixes: string[]): boolean {
  return prefixes.some((prefix) => paneKey.startsWith(prefix))
}

/** Panes of this worktree whose agent is gone while the terminal lives on (shell back in front, or a failed resume). */
export function selectExitedAgentPaneKeysForWorktree(
  state: PaneNoticeState,
  worktreeId: string
): Record<string, true> {
  const prefixes = worktreeTabPrefixes(state, worktreeId)
  if (prefixes.length === 0) {
    return EMPTY_RECORD
  }
  const exited: Record<string, true> = {}
  for (const [paneKey, foreground] of Object.entries(state.paneForegroundAgentByPaneKey ?? {})) {
    // Why: shellForeground is the process-checked OSC 133;D proof that the launched agent exited.
    if (foreground.shellForeground && belongsToWorktree(paneKey, prefixes)) {
      exited[paneKey] = true
    }
  }
  for (const [paneKey, held] of Object.entries(state.heldOrchestrationMessagesByPaneKey ?? {})) {
    if (held.resumeFailed && belongsToWorktree(paneKey, prefixes)) {
      exited[paneKey] = true
    }
  }
  return exited
}

export function selectHeldMessageCountsForWorktree(
  state: PaneNoticeState,
  worktreeId: string
): Record<string, number> {
  const prefixes = worktreeTabPrefixes(state, worktreeId)
  const held: Record<string, number> = {}
  for (const [paneKey, entry] of Object.entries(state.heldOrchestrationMessagesByPaneKey ?? {})) {
    if (entry.count > 0 && belongsToWorktree(paneKey, prefixes)) {
      held[paneKey] = entry.count
    }
  }
  return held
}

/** Finished agents of this worktree that Orca put to sleep and that wake in their own pane (54). */
export function selectHibernatedAgentRecordsForWorktree(
  state: Pick<AppState, 'sleepingAgentSessionsByPaneKey'>,
  worktreeId: string
): Record<string, SleepingAgentSessionRecord> {
  const hibernated: Record<string, SleepingAgentSessionRecord> = {}
  for (const record of Object.values(state.sleepingAgentSessionsByPaneKey ?? {})) {
    if (record.worktreeId === worktreeId && isPassiveCompletedHibernationEvidence(record)) {
      hibernated[record.paneKey] = record
    }
  }
  return hibernated
}
