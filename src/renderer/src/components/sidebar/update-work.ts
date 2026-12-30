import type { FolderWorkspace, ProjectGroup } from '../../../../shared/types'
import type { CreateWorkDependencies } from './create-work'
import { toFolderWorkspaceLinkedTask } from './folder-workspace-composer-helpers'
import { basenameOfFolderPath, type WorkCreationDraft } from './work-creation-draft'
import { diffWorkDraft, hasWorkDraftChanges, type WorkEditSource } from './work-edit-draft'
import { renderWorkPmGuide } from '../../../../shared/work-pm-guide'
import { newlyLinkedRooms } from './work-messenger-rooms'
import type { WorkPmGuideWriteResult } from './work-pm-guide'
import {
  attachProjectsToWork,
  detachProjectFromWork,
  type WorkProjectFailure
} from './work-member-worktrees'

export type UpdateWorkDependencies = Pick<
  CreateWorkDependencies,
  | 'createFolderWorkspace'
  | 'writePmGuide'
  | 'repos'
  | 'worktrees'
  | 'defaultBranchByRepoId'
  | 'createWorktree'
  | 'bindWorktreeToWork'
  | 'onProjectProgress'
  | 'prefetchLinkedRooms'
> & {
  updateProjectGroup: (
    groupId: string,
    updates: Partial<
      Pick<
        ProjectGroup,
        | 'name'
        | 'referenceFolderPaths'
        | 'startDate'
        | 'dueDate'
        | 'color'
        | 'icon'
        | 'linkedSources'
      >
    >
  ) => Promise<boolean>
  updateFolderWorkspace: (
    folderWorkspaceId: string,
    updates: Partial<Pick<FolderWorkspace, 'name' | 'folderPath' | 'linkedTask'>>
  ) => Promise<boolean>
}

export type UpdateWorkOutcome = {
  changed: boolean
  groupSaved: boolean
  folderSaved: boolean
  failedProjects: WorkProjectFailure[]
  failedProjectIds: string[]
  pmGuide: WorkPmGuideWriteResult | null
}

/**
 * Persists only what the user changed. Each slot is saved independently and
 * reported separately, mirroring `createWork`: a Work the user can already see
 * must not be rolled back because one slot refused. Adding a project creates or
 * reuses its worktree named for this Work off that repo's base; removing one detaches its member
 * worktrees without deleting them.
 */
export async function updateWork(
  source: WorkEditSource,
  draft: WorkCreationDraft,
  dependencies: UpdateWorkDependencies
): Promise<UpdateWorkOutcome> {
  const linkedTask = toFolderWorkspaceLinkedTask(draft.linkedTask)
  const changes = diffWorkDraft(source, draft, linkedTask)
  if (!hasWorkDraftChanges(changes)) {
    return {
      changed: false,
      groupSaved: true,
      folderSaved: true,
      failedProjects: [],
      failedProjectIds: [],
      pmGuide: null
    }
  }
  const groupId = source.group.id
  const name = changes.name ?? source.group.name

  const groupUpdates: Partial<
    Pick<
      ProjectGroup,
      'name' | 'referenceFolderPaths' | 'startDate' | 'dueDate' | 'color' | 'icon' | 'linkedSources'
    >
  > = {
    ...(changes.name !== null ? { name: changes.name } : {}),
    ...(changes.referenceFolderPaths !== null
      ? { referenceFolderPaths: changes.referenceFolderPaths }
      : {}),
    ...(changes.startDate !== null ? { startDate: changes.startDate } : {}),
    ...(changes.dueDate !== null ? { dueDate: changes.dueDate } : {}),
    ...(changes.color !== null ? { color: changes.color || null } : {}),
    ...(changes.icon !== null ? { icon: changes.icon.value } : {}),
    ...(changes.linkedSources !== null ? { linkedSources: changes.linkedSources } : {})
  }
  const groupSaved =
    Object.keys(groupUpdates).length > 0
      ? await dependencies.updateProjectGroup(groupId, groupUpdates)
      : true
  if (groupSaved && changes.linkedSources !== null) {
    const added = newlyLinkedRooms(source.group.linkedSources ?? [], changes.linkedSources)
    if (added.length > 0) {
      dependencies.prefetchLinkedRooms?.(groupId, added)
    }
  }

  let folderWorkspace = source.folderWorkspace
  let folderSaved = true
  if (changes.folderPath !== null || changes.linkedTask !== null) {
    if (folderWorkspace) {
      folderSaved = await dependencies.updateFolderWorkspace(folderWorkspace.id, {
        ...(changes.folderPath !== null
          ? {
              folderPath: changes.folderPath,
              name: basenameOfFolderPath(changes.folderPath) || name
            }
          : {}),
        ...(changes.linkedTask !== null ? { linkedTask: changes.linkedTask.value } : {})
      })
      if (folderSaved) {
        folderWorkspace = {
          ...folderWorkspace,
          folderPath: changes.folderPath ?? folderWorkspace.folderPath,
          linkedTask: changes.linkedTask ? changes.linkedTask.value : folderWorkspace.linkedTask
        }
      }
    } else if (changes.folderPath !== null) {
      folderWorkspace = await dependencies.createFolderWorkspace({
        projectGroupId: groupId,
        name: basenameOfFolderPath(changes.folderPath) || name,
        folderPath: changes.folderPath,
        ...(linkedTask ? { linkedTask } : {})
      })
      folderSaved = folderWorkspace !== null
    }
  }

  const pmGuide =
    changes.writePmGuide && folderWorkspace
      ? await dependencies.writePmGuide({
          folderPath: folderWorkspace.folderPath,
          connectionId: folderWorkspace.connectionId ?? draft.connectionId,
          content: renderWorkPmGuide({
            workName: name,
            groupId,
            referenceFolderPaths:
              changes.referenceFolderPaths ?? source.group.referenceFolderPaths ?? []
          })
        })
      : null

  const failedProjects: WorkProjectFailure[] = []
  if (changes.addedProjectIds.length > 0) {
    const attached = await attachProjectsToWork({
      group: { id: groupId },
      projectIds: changes.addedProjectIds,
      dependencies
    })
    failedProjects.push(...attached.failedProjects)
  }
  for (const projectId of changes.removedProjectIds) {
    if (!(await detachProjectFromWork({ groupId, projectId, dependencies }))) {
      failedProjects.push({ projectId, reason: 'bind_failed' })
    }
  }

  return {
    changed: true,
    groupSaved,
    folderSaved,
    failedProjects,
    failedProjectIds: failedProjects.map((failure) => failure.projectId),
    pmGuide
  }
}
