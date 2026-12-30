import type { DashboardCard } from '../../../../shared/dashboard-snapshot'
import { resolveAgentRowParentPaneKey } from './agent-row-lineage-model'
import type { DashboardAgentRow } from './useDashboardData'

export type CardWithRow = { card: DashboardCard; row: DashboardAgentRow }

/**
 * Stamps `parentPaneKey` across every workspace at once. Why: a coordinator
 * often dispatches children into other worktrees, so per-worktree lineage
 * (what the sidebar uses) misses those links.
 */
export function linkCardParents(entries: readonly CardWithRow[]): DashboardCard[] {
  const rowsByPaneKey = new Map<string, DashboardAgentRow>()
  const paneKeyByTerminalHandle = new Map<string, string>()
  for (const { row } of entries) {
    if (!rowsByPaneKey.has(row.paneKey)) {
      rowsByPaneKey.set(row.paneKey, row)
    }
    const handle = row.entry.terminalHandle
    if (handle && !paneKeyByTerminalHandle.has(handle)) {
      paneKeyByTerminalHandle.set(handle, row.paneKey)
    }
  }
  return entries.map(({ card, row }) => {
    // Task subagents have no pane; their parent is the pane they activate.
    const parent =
      row.rowSource === 'subagent'
        ? row.activationPaneKey
        : resolveAgentRowParentPaneKey(row, rowsByPaneKey, paneKeyByTerminalHandle)
    return parent && parent !== card.paneKey ? { ...card, parentPaneKey: parent } : card
  })
}
