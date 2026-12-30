import type { AppState } from '@/store/types'
import { parsePaneKey } from '../../../../shared/stable-pane-id'

type SenderLabelState = Pick<
  AppState,
  'agentStatusByPaneKey' | 'tabsByWorktree' | 'runtimePaneKeyByTerminalHandle'
>

function tabLabel(state: SenderLabelState, tabId: string | undefined): string | undefined {
  if (!tabId) {
    return undefined
  }
  for (const tabs of Object.values(state.tabsByWorktree)) {
    const tab = tabs.find((candidate) => candidate.id === tabId)
    if (tab) {
      // Why: agent tab titles churn with spinner frames; only names a person or `--title` chose identify the sender.
      return tab.customTitle?.trim() || tab.quickCommandLabel?.trim() || undefined
    }
  }
  return undefined
}

/** Human name for an orchestration sender handle: its tab's given title, else its dispatch display name. */
export function selectOrchestrationSenderLabel(
  state: SenderLabelState,
  handle: string
): string | null {
  // Why (53): the runtime knows every live handle's pane, including handles adopted after a restart
  // and senders whose status row carries no handle (restored from the startup snapshot, or a shell).
  const runtimePaneKey = state.runtimePaneKeyByTerminalHandle?.[handle]
  const runtimeLabel = runtimePaneKey
    ? tabLabel(state, parsePaneKey(runtimePaneKey)?.tabId)
    : undefined
  if (runtimeLabel) {
    return runtimeLabel
  }
  for (const entry of Object.values(state.agentStatusByPaneKey)) {
    if (entry.terminalHandle !== handle) {
      continue
    }
    const label = tabLabel(state, parsePaneKey(entry.paneKey)?.tabId ?? entry.tabId)
    return label || entry.orchestration?.displayName?.trim() || null
  }
  return null
}
