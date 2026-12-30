import type { SleepingAgentSessionRecord } from '../../../shared/agent-session-resume'
import { isPassiveCompletedHibernationEvidence } from './sleeping-agent-pane-ownership'

/**
 * Panes whose completed agent was hibernated and wakes in the same pane, for
 * the runtime graph (35): main keeps their `term_…` handles across the wake.
 * Why only these: manual worktree sleep reopens agents in new tabs, so its
 * pane keys (and handles) cannot carry over.
 */
export function getHibernatedAgentGraphPanes(
  records: Record<string, SleepingAgentSessionRecord | undefined>
): { paneKey: string; worktreeId: string; agent: string }[] {
  const panes: { paneKey: string; worktreeId: string; agent: string }[] = []
  for (const record of Object.values(records)) {
    if (record && isPassiveCompletedHibernationEvidence(record)) {
      // Why: hibernation clears the pane's hook status, so main learns the slept agent from here (49 C resumes only Claude with a prompt).
      panes.push({ paneKey: record.paneKey, worktreeId: record.worktreeId, agent: record.agent })
    }
  }
  return panes
}
