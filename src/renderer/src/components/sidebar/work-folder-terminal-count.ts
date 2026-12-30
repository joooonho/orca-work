import type { AppState } from '@/store'
import { getProjectGroupSubtreeIds } from '../../../../shared/project-groups'
import {
  buildWorkFolderTerminalCleanupPlan,
  selectWorkFolderWorkspaceIds
} from './work-folder-terminal-cleanup'

/**
 * How many terminals the Work's document folder currently owns. The delete
 * confirmation states this number, because those terminals are the part of the
 * delete the user cannot see in the sidebar and cannot undo.
 */
export function selectWorkFolderTerminalCount(state: AppState, groupId: string | null): number {
  if (!groupId) {
    return 0
  }
  const groupIds = getProjectGroupSubtreeIds(state.projectGroups ?? [], groupId)
  const folderWorkspaceIds = selectWorkFolderWorkspaceIds(state.folderWorkspaces, groupIds)
  return buildWorkFolderTerminalCleanupPlan(
    { tabsByWorktree: state.tabsByWorktree, ptyIdsByTabId: state.ptyIdsByTabId },
    folderWorkspaceIds
  ).tabIds.length
}
