import { folderWorkspaceKey } from '../../../../shared/workspace-scope'
import type { FolderWorkspace } from '../../../../shared/types'

/**
 * A Work's document folder ("문서함") hosts its own terminals under the
 * `folder:<id>` workspace key. `projectGroup.delete` drops the folder workspace
 * rows but never touches those terminals, so deleting a Work has to collect and
 * kill them explicitly — otherwise the PTYs outlive every row that referenced
 * them and no surface can reach them again.
 */
export type WorkFolderTerminalCleanupPlan = {
  /** `folder:<id>` keys to purge from every worktree-scoped renderer map. */
  workspaceKeys: string[]
  /** Terminal tab ids that belonged to those workspace keys. */
  tabIds: string[]
  /** Locally-spawned PTYs to kill. Remote (`remote:`) PTYs are excluded. */
  localPtyIds: string[]
}

type TerminalTabsSnapshot = {
  tabsByWorktree: Readonly<Record<string, readonly { id: string }[]>>
  ptyIdsByTabId: Readonly<Record<string, readonly string[]>>
}

export function selectWorkFolderWorkspaceIds(
  folderWorkspaces: readonly FolderWorkspace[],
  projectGroupIds: ReadonlySet<string>
): string[] {
  return folderWorkspaces
    .filter((workspace) => projectGroupIds.has(workspace.projectGroupId))
    .map((workspace) => workspace.id)
}

export function buildWorkFolderTerminalCleanupPlan(
  snapshot: TerminalTabsSnapshot,
  folderWorkspaceIds: readonly string[]
): WorkFolderTerminalCleanupPlan {
  const workspaceKeys: string[] = []
  const tabIds: string[] = []
  const localPtyIds: string[] = []
  const seenWorkspaceKeys = new Set<string>()
  const seenPtyIds = new Set<string>()

  for (const folderWorkspaceId of folderWorkspaceIds) {
    const workspaceKey = folderWorkspaceKey(folderWorkspaceId)
    if (seenWorkspaceKeys.has(workspaceKey)) {
      continue
    }
    seenWorkspaceKeys.add(workspaceKey)
    workspaceKeys.push(workspaceKey)

    for (const tab of snapshot.tabsByWorktree[workspaceKey] ?? []) {
      tabIds.push(tab.id)
      for (const ptyId of snapshot.ptyIdsByTabId[tab.id] ?? []) {
        // Why: remote PTYs are owned by the runtime host and are stopped over RPC, not killed locally.
        if (!ptyId.startsWith('remote:') && !seenPtyIds.has(ptyId)) {
          seenPtyIds.add(ptyId)
          localPtyIds.push(ptyId)
        }
      }
    }
  }

  return { workspaceKeys, tabIds, localPtyIds }
}
