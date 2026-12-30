import type { FolderWorkspace, ProjectGroup, TuiAgent } from '../../../../shared/types'
import type { WorkLinkedSource } from '../../../../shared/work-linked-sources'
import type { WorkCreationDraft } from './work-creation-draft'
import { basenameOfFolderPath } from './work-creation-draft'
import { toFolderWorkspaceLinkedTask } from './folder-workspace-composer-helpers'
import { renderWorkPmGuide } from '../../../../shared/work-pm-guide'
import type { WorkPmGuideWriteResult } from './work-pm-guide'
import {
  attachProjectsToWork,
  type WorkMembershipDependencies,
  type WorkProjectFailure
} from './work-member-worktrees'

export type CreateWorkDependencies = WorkMembershipDependencies & {
  createProjectGroup: (name: string) => Promise<ProjectGroup | null>
  createFolderWorkspace: (args: {
    projectGroupId: string
    name?: string
    folderPath?: string | null
    linkedTask?: FolderWorkspace['linkedTask']
    createdWithAgent?: FolderWorkspace['createdWithAgent']
  }) => Promise<FolderWorkspace | null>
  /** Agent the document folder's first terminal will run (the caller starts it after activation); recorded so reopening relaunches it. */
  folderAgent?: TuiAgent
  updateProjectGroup: (
    groupId: string,
    updates: Partial<
      Pick<
        ProjectGroup,
        'referenceFolderPaths' | 'startDate' | 'dueDate' | 'color' | 'icon' | 'linkedSources'
      >
    >
  ) => Promise<boolean>
  writePmGuide: (args: {
    folderPath: string
    connectionId: string | null
    content: string
  }) => Promise<WorkPmGuideWriteResult>
  /** Starts fetching newly linked rooms once the link is saved; never awaited. */
  prefetchLinkedRooms?: (groupId: string, rooms: readonly WorkLinkedSource[]) => void
}

export type CreateWorkOutcome = {
  group: ProjectGroup
  folderWorkspace: FolderWorkspace | null
  attachedProjectIds: string[]
  /** Projects the Work was created without, with why. */
  failedProjects: WorkProjectFailure[]
  failedProjectIds: string[]
  /** `null` when no guide was requested or there is no primary folder to put it in. */
  pmGuide: WorkPmGuideWriteResult | null
  referenceFoldersSaved: boolean
}

/**
 * Creates the Work, then fills its slots. The group is created first because
 * both the document folder and the member worktrees are keyed by its id; a
 * failure after that point leaves a usable (if under-filled) Work rather than
 * rolling back, since deleting a group the user can already see is worse than
 * reporting which slots did not take.
 */
export async function createWork(
  draft: WorkCreationDraft,
  dependencies: CreateWorkDependencies
): Promise<CreateWorkOutcome> {
  const name = draft.name.trim()
  const group = await dependencies.createProjectGroup(name)
  if (!group) {
    throw new Error('project_group_create_failed')
  }

  const folderPath = draft.folderPath.trim()
  const linkedTask = toFolderWorkspaceLinkedTask(draft.linkedTask)
  const folderWorkspace = folderPath
    ? await dependencies.createFolderWorkspace({
        projectGroupId: group.id,
        name: basenameOfFolderPath(folderPath) || name,
        folderPath,
        ...(linkedTask ? { linkedTask } : {}),
        ...(dependencies.folderAgent ? { createdWithAgent: dependencies.folderAgent } : {})
      })
    : null

  const referenceFolderPaths = [...draft.referenceFolderPaths]
  const startDate = draft.startDate.trim()
  const dueDate = draft.dueDate.trim()
  const color = draft.color.trim()
  const icon = draft.icon
  const linkedSources = [...draft.linkedSources]
  // Why: `projectGroup.create` takes only a name; the schedule rides the same
  // follow-up update as the reference folders so the create surface stays small.
  const referenceFoldersSaved =
    referenceFolderPaths.length > 0 ||
    startDate ||
    dueDate ||
    color ||
    icon ||
    linkedSources.length > 0
      ? await dependencies.updateProjectGroup(group.id, {
          ...(referenceFolderPaths.length > 0 ? { referenceFolderPaths } : {}),
          ...(startDate ? { startDate } : {}),
          ...(dueDate ? { dueDate } : {}),
          ...(color ? { color } : {}),
          ...(icon ? { icon } : {}),
          ...(linkedSources.length > 0 ? { linkedSources } : {})
        })
      : true
  if (referenceFoldersSaved && linkedSources.length > 0) {
    dependencies.prefetchLinkedRooms?.(group.id, linkedSources)
  }

  const pmGuide =
    folderWorkspace && draft.createPmGuide
      ? await dependencies.writePmGuide({
          folderPath: folderWorkspace.folderPath,
          connectionId: folderWorkspace.connectionId ?? draft.connectionId,
          content: renderWorkPmGuide({
            workName: name,
            groupId: group.id,
            referenceFolderPaths
          })
        })
      : null

  const { attachedProjectIds, failedProjects } = await attachProjectsToWork({
    group,
    projectIds: draft.selectedProjectIds,
    dependencies
  })

  return {
    group,
    folderWorkspace,
    attachedProjectIds,
    failedProjects,
    failedProjectIds: failedProjects.map((failure) => failure.projectId),
    pmGuide,
    referenceFoldersSaved
  }
}
