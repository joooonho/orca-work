import type { AppState } from '@/store/types'
import {
  isPassiveCompletedHibernationEvidence,
  type SleepingAgentSessionRecord
} from '../../../shared/agent-session-resume'
import type { AgentStatusEntry } from '../../../shared/agent-status-types'
import { parsePaneKey } from '../../../shared/stable-pane-id'

/** The completed turn an agent was put to sleep on, as the status entry its row shows. */
export function statusEntryFromHibernatedRecord(
  record: SleepingAgentSessionRecord,
  paneKey: string = record.paneKey
): AgentStatusEntry {
  return {
    state: 'done',
    prompt: record.prompt,
    ...(record.lastAssistantMessage ? { lastAssistantMessage: record.lastAssistantMessage } : {}),
    ...(record.terminalTitle ? { terminalTitle: record.terminalTitle } : {}),
    updatedAt: record.updatedAt,
    stateStartedAt: record.updatedAt,
    paneKey,
    agentType: record.agent,
    providerSession: record.providerSession,
    stateHistory: []
  }
}

/**
 * Call before clearing the record of an agent that wakes in `paneKey`. After an app restart the
 * record is all its row rests on, and a resumed agent reports nothing until it gets new work (54).
 */
export function keepRowOfWokenAgent(
  state: AppState,
  record: SleepingAgentSessionRecord,
  paneKey: string
): void {
  const tabId = parsePaneKey(paneKey)?.tabId
  const tab = state.tabsByWorktree[record.worktreeId]?.find((candidate) => candidate.id === tabId)
  // Why: a pane closed while its agent was waking has lost its tab or record; its row must not return.
  if (
    !tab ||
    !state.sleepingAgentSessionsByPaneKey[record.paneKey] ||
    !isPassiveCompletedHibernationEvidence(record)
  ) {
    return
  }
  const live = state.agentStatusByPaneKey[paneKey]
  if (live) {
    // Why: a failed resume drops the live status with its row, so only the pre-sleep completion moves over.
    if (live.state !== 'done' || live.interrupted || live.updatedAt > record.updatedAt) {
      return
    }
  } else if (state.retainedAgentsByPaneKey[paneKey]) {
    return
  }
  state.dropHibernatedAgentStatusPane(record.worktreeId, paneKey, {
    retainedCompletionEvidence: [
      {
        entry: statusEntryFromHibernatedRecord(record, paneKey),
        worktreeId: record.worktreeId,
        tab,
        agentType: record.agent,
        startedAt: record.updatedAt
      }
    ]
  })
}
