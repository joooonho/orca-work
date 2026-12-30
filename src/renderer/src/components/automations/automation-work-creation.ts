import type { FolderWorkspace, ProjectGroup } from '../../../../shared/types'
import { basenameOfFolderPath } from '@/components/sidebar/work-creation-draft'
import { folderWorkspaceKey } from '../../../../shared/workspace-scope'
import type { FolderWorkspacePathStatus } from '../../../../shared/folder-workspace-path-status'
import { blocksFolderWorkspaceActivation } from '../../../../shared/folder-workspace-path-status'
import type { AutomationFolderWorkspaceOption } from './automation-target-options'

/**
 * The Work an automation creates for itself: a `ProjectGroup` with one document
 * folder and nothing else. Member worktrees, schedule, color and the PM guide
 * are deliberately left out — an assistant needs only somewhere to run, and the
 * rest is filled in from the Work's own screen when the user wants it.
 */
export type AutomationWorkDraft = {
  name: string
  folderPath: string
  status: FolderWorkspacePathStatus | null
}

export const EMPTY_AUTOMATION_WORK_DRAFT: AutomationWorkDraft = {
  name: '',
  folderPath: '',
  status: null
}

export type AutomationWorkBlocker =
  | 'folder-required'
  | 'folder-path-unchecked'
  | 'folder-path-unusable'

/**
 * Why: unlike a Work created from the sidebar, this one exists *to be* a run
 * target, so an empty folder is a blocker rather than an allowed empty slot.
 */
export function getAutomationWorkBlocker(draft: AutomationWorkDraft): AutomationWorkBlocker | null {
  const folderPath = draft.folderPath.trim()
  if (folderPath.length === 0) {
    return 'folder-required'
  }
  if (!draft.status || draft.status.path !== folderPath) {
    return 'folder-path-unchecked'
  }
  if (!draft.status.exists || blocksFolderWorkspaceActivation(draft.status)) {
    return 'folder-path-unusable'
  }
  return null
}

export function canSubmitAutomationWork(draft: AutomationWorkDraft): boolean {
  return getAutomationWorkBlocker(draft) === null
}

/** Falls back to the folder's own basename, matching how the sidebar names a Work. */
export function resolveAutomationWorkName(draft: AutomationWorkDraft): string {
  const typed = draft.name.trim()
  return typed.length > 0 ? typed : basenameOfFolderPath(draft.folderPath)
}

/**
 * Shapes the freshly created Work as a picker option so the caller can select it
 * through the same path an existing folder takes.
 */
export function toAutomationFolderWorkspaceOption(
  group: ProjectGroup,
  folderWorkspace: FolderWorkspace
): AutomationFolderWorkspaceOption {
  return {
    folderWorkspace,
    workName: group.name,
    workspaceId: folderWorkspaceKey(folderWorkspace.id)
  }
}

export type CreateAutomationWorkDependencies = {
  createProjectGroup: (name: string) => Promise<ProjectGroup | null>
  createFolderWorkspace: (args: {
    projectGroupId: string
    name?: string
    folderPath?: string | null
  }) => Promise<FolderWorkspace | null>
}

/**
 * Why not `createWork()`: that one fills every slot a Work can have, so calling
 * it here would mean injecting six membership dependencies it must never use.
 * The two calls below are the whole of a minimal Work.
 *
 * The group is created first and is deliberately kept when the folder fails —
 * same reasoning as `createWork()`: an empty Work the user can see and finish is
 * better than a rollback that hides what happened.
 */
export async function createAutomationWork(
  draft: AutomationWorkDraft,
  dependencies: CreateAutomationWorkDependencies
): Promise<AutomationFolderWorkspaceOption> {
  const name = resolveAutomationWorkName(draft)
  const group = await dependencies.createProjectGroup(name)
  if (!group) {
    throw new Error('project_group_create_failed')
  }
  const folderPath = draft.folderPath.trim()
  const folderWorkspace = await dependencies.createFolderWorkspace({
    projectGroupId: group.id,
    name: basenameOfFolderPath(folderPath) || name,
    folderPath
  })
  if (!folderWorkspace) {
    throw new Error('folder_workspace_create_failed')
  }
  return toAutomationFolderWorkspaceOption(group, folderWorkspace)
}
