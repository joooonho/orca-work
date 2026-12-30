import { isWorkGroup } from '../../../../shared/project-groups'
import { folderWorkspaceKey } from '../../../../shared/workspace-scope'
import type { FolderWorkspace, ProjectGroup } from '../../../../shared/types'

/**
 * What an automation can run in. A repo target still picks a worktree afterwards;
 * a folder-workspace target is the run location itself, so it needs no second pick.
 */
export type AutomationTargetOption =
  | { kind: 'repo'; repoId: string }
  | { kind: 'folder-workspace'; folderWorkspaceId: string; workspaceId: string }

/** A folder workspace plus the Work ("일") it belongs to, for labelling the row. */
export type AutomationFolderWorkspaceOption = {
  folderWorkspace: FolderWorkspace
  /** The Work this document folder belongs to; null when its group is gone. */
  workName: string | null
  workspaceId: string
}

export function getAutomationFolderWorkspaceOptions(
  folderWorkspaces: readonly FolderWorkspace[],
  projectGroups: readonly ProjectGroup[]
): AutomationFolderWorkspaceOption[] {
  const workGroupById = new Map(projectGroups.filter(isWorkGroup).map((group) => [group.id, group]))
  return folderWorkspaces
    .filter((folderWorkspace) => !folderWorkspace.isArchived)
    .filter((folderWorkspace) => workGroupById.has(folderWorkspace.projectGroupId))
    .map((folderWorkspace) => ({
      folderWorkspace,
      workName: workGroupById.get(folderWorkspace.projectGroupId)?.name ?? null,
      workspaceId: folderWorkspaceKey(folderWorkspace.id)
    }))
}

export function searchAutomationFolderWorkspaceOptions(
  options: readonly AutomationFolderWorkspaceOption[],
  query: string
): AutomationFolderWorkspaceOption[] {
  const trimmed = query.trim().toLowerCase()
  if (!trimmed) {
    return [...options]
  }
  return options.filter((option) =>
    [option.folderWorkspace.name, option.workName ?? '', option.folderWorkspace.folderPath].some(
      (field) => field.toLowerCase().includes(trimmed)
    )
  )
}

export function findAutomationFolderWorkspaceOption(
  options: readonly AutomationFolderWorkspaceOption[],
  workspaceId: string | null | undefined
): AutomationFolderWorkspaceOption | null {
  if (!workspaceId) {
    return null
  }
  return options.find((option) => option.workspaceId === workspaceId) ?? null
}
