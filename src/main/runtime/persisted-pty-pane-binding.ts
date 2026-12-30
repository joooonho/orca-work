import { isTerminalLeafId, makePaneKey } from '../../shared/stable-pane-id'
import type { WorkspaceSessionState } from '../../shared/types'

export type PersistedPtyPaneBinding = {
  worktreeId: string
  tabId: string
  paneKey: string
  /** Leaves the persisted layout binds to a PTY; 1 means closing the PTY's pane closes the tab. */
  boundLeafCount: number
}

/**
 * The pane a PTY belongs to according to the persisted workspace session.
 * Why (53): daemon PTYs restored after a restart reach the runtime from the controller listing,
 * which carries no pane identity, and a never-mounted pane never registers a graph leaf.
 */
export function findPersistedPtyPaneBinding(
  session: WorkspaceSessionState | null | undefined,
  ptyId: string
): PersistedPtyPaneBinding | null {
  let match: PersistedPtyPaneBinding | null = null
  for (const [worktreeId, tabs] of Object.entries(session?.tabsByWorktree ?? {})) {
    for (const tab of tabs) {
      const ptyIdsByLeafId = session?.terminalLayoutsByTabId?.[tab.id]?.ptyIdsByLeafId ?? {}
      const boundLeaves = Object.entries(ptyIdsByLeafId).filter(
        ([leafId, boundPtyId]) => isTerminalLeafId(leafId) && Boolean(boundPtyId)
      )
      for (const [leafId, boundPtyId] of boundLeaves) {
        if (boundPtyId !== ptyId) {
          continue
        }
        if (match) {
          // Why: a duplicate binding is stale or corrupt; guessing could clear another pane.
          return null
        }
        match = {
          worktreeId,
          tabId: tab.id,
          paneKey: makePaneKey(tab.id, leafId),
          boundLeafCount: boundLeaves.length
        }
      }
    }
  }
  return match
}
