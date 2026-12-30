import { isWorkGroup } from '../../../../shared/project-groups'
import type { FolderWorkspace, ProjectGroup, Worktree } from '../../../../shared/types'
import { getWorkDueState, todayIsoDate, type WorkDueState } from '../../../../shared/work-schedule'
import { getWorkStatus, type WorkStatus } from '../../../../shared/work-status'

/** One row of the Work list: the Work itself plus the slot counts it was filled with. */
export type WorkListEntry = {
  group: ProjectGroup
  projectCount: number
  /** The Work's document folder ("문서함"), when one was connected. */
  documentFolderPath: string | null
  linkedTaskTitle: string | null
  dueState: WorkDueState
  status: WorkStatus
}

export function selectWorkListEntries(state: {
  projectGroups: readonly ProjectGroup[]
  folderWorkspaces: readonly FolderWorkspace[]
  /** Members are worktrees; a project counts once however many of its worktrees are in the Work. */
  worktrees: readonly Worktree[]
  /** `YYYY-MM-DD` the D-day badge counts from; inject it to pin tests. */
  today?: string
}): WorkListEntry[] {
  const today = state.today ?? todayIsoDate()
  const projectIdsByGroupId = new Map<string, Set<string>>()
  for (const worktree of state.worktrees) {
    if (worktree.projectGroupId) {
      const ids = projectIdsByGroupId.get(worktree.projectGroupId) ?? new Set<string>()
      ids.add(worktree.repoId)
      projectIdsByGroupId.set(worktree.projectGroupId, ids)
    }
  }

  const folderByGroupId = new Map<string, FolderWorkspace>()
  for (const workspace of state.folderWorkspaces) {
    // Why: a group can hold several folder workspaces; the earliest is the one
    // Work creation attached, so later ad-hoc folders don't displace it.
    const existing = folderByGroupId.get(workspace.projectGroupId)
    if (!existing || workspace.createdAt < existing.createdAt) {
      folderByGroupId.set(workspace.projectGroupId, workspace)
    }
  }

  return state.projectGroups
    .filter(isWorkGroup)
    .map((group) => {
      const folder = folderByGroupId.get(group.id)
      return {
        group,
        projectCount: projectIdsByGroupId.get(group.id)?.size ?? 0,
        documentFolderPath: folder?.folderPath ?? null,
        linkedTaskTitle: folder?.linkedTask?.title ?? null,
        dueState: getWorkDueState(group.dueDate, today),
        status: getWorkStatus(group)
      }
    })
    .sort((a, b) => b.group.createdAt - a.group.createdAt)
}
