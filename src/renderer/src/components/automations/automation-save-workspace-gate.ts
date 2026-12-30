import { isFolderWorkspaceWorkspaceId } from '../../../../shared/folder-workspace-selector'
import type { AutomationWorkspaceMode } from '../../../../shared/automations-types'

/**
 * Whether the draft's run target still exists, checked before saving.
 *
 * Why the folder-workspace branch: such a target is always `existing` but is not
 * a worktree, so it is absent from `worktrees` and would otherwise be rejected as
 * missing. Only `getKnownWorktreeById` resolves one.
 */
export function isAutomationWorkspaceSelectable(args: {
  workspaceMode: AutomationWorkspaceMode
  workspaceId: string
  worktreeIds: readonly string[]
}): boolean {
  if (args.workspaceMode !== 'existing') {
    return true
  }
  if (isFolderWorkspaceWorkspaceId(args.workspaceId)) {
    return true
  }
  return args.worktreeIds.includes(args.workspaceId)
}
