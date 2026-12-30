import type { Repo, Worktree } from '../../../../shared/types'
import {
  normalizeWorkBranchName,
  resolveWorkMemberBranchName
} from '../../../../shared/work-branch-naming'

/**
 * A Work's members are worktrees (`Worktree.projectGroupId`), one per project,
 * each on `<that repo's base>-<n>`. Everything that reads or changes
 * membership goes through here so the create pane, the edit pane, the delete
 * dialog, and the list agree.
 */

export { normalizeWorkBranchName }

export type WorkMembershipFailureReason = 'worktree_create_failed' | 'bind_failed'

export type WorkProjectFailure = {
  projectId: string
  reason: WorkMembershipFailureReason
}

export type WorkProjectProgress = 'creating' | 'binding' | 'done' | 'failed'

export type WorkMembershipDependencies = {
  /** Every registered project; the base branch each member is named after comes from here. */
  repos: readonly Repo[]
  /** Every worktree Orca knows; member names step past the branches these hold. */
  worktrees: readonly Worktree[]
  /** Default branch per repo (from {@link useRepoDefaultBranches}); `null`/missing falls back to the main checkout. */
  defaultBranchByRepoId: ReadonlyMap<string, string | null>
  /** Creates a worktree named `branchName` off `baseBranch` (runtime default when null). Throws on failure. */
  createWorktree: (
    projectId: string,
    branchName: string,
    baseBranch: string | null
  ) => Promise<Worktree>
  /** `worktree.set projectGroupId`; `null` detaches. Throws on failure. */
  bindWorktreeToWork: (worktreeId: string, groupId: string | null) => Promise<void>
  onProjectProgress?: (projectId: string, status: WorkProjectProgress) => void
}

export function selectWorkMemberWorktrees(
  worktrees: readonly Worktree[],
  groupId: string
): Worktree[] {
  return worktrees.filter((worktree) => worktree.projectGroupId === groupId)
}

export function selectWorkMemberProjectIds(
  worktrees: readonly Worktree[],
  groupId: string
): Set<string> {
  return new Set(selectWorkMemberWorktrees(worktrees, groupId).map((worktree) => worktree.repoId))
}

/**
 * Gives each project one fresh member worktree off its base (`master-2`, …) and
 * binds it. Never adopts an existing worktree — the name says nothing about
 * ownership, so a same-named one may be the user's. Sequential on purpose — SSH
 * repos are slow and the caller shows per-project progress.
 */
export async function attachProjectsToWork(args: {
  group: { id: string }
  projectIds: Iterable<string>
  dependencies: WorkMembershipDependencies
}): Promise<{
  attachedProjectIds: string[]
  failedProjects: WorkProjectFailure[]
}> {
  const { dependencies } = args
  const groupId = args.group.id
  const attachedProjectIds: string[] = []
  const failedProjects: WorkProjectFailure[] = []
  const report = (projectId: string, status: WorkProjectProgress): void =>
    dependencies.onProjectProgress?.(projectId, status)

  for (const projectId of args.projectIds) {
    const repoWorktrees = dependencies.worktrees.filter((worktree) => worktree.repoId === projectId)
    const { branchName, baseBranch } = resolveWorkMemberBranchName({
      repo: dependencies.repos.find((repo) => repo.id === projectId),
      repoWorktrees,
      defaultBranch: dependencies.defaultBranchByRepoId.get(projectId)
    })
    report(projectId, 'creating')
    let worktree: Worktree
    try {
      worktree = await dependencies.createWorktree(projectId, branchName, baseBranch)
    } catch (error) {
      console.error('Failed to create a Work member worktree:', error)
      failedProjects.push({ projectId, reason: 'worktree_create_failed' })
      report(projectId, 'failed')
      continue
    }

    report(projectId, 'binding')
    try {
      await dependencies.bindWorktreeToWork(worktree.id, groupId)
    } catch (error) {
      // Why: the worktree exists but is not a member; the user can attach it later.
      console.error('Failed to bind a worktree to its Work:', error)
      failedProjects.push({ projectId, reason: 'bind_failed' })
      report(projectId, 'failed')
      continue
    }
    attachedProjectIds.push(projectId)
    report(projectId, 'done')
  }
  return { attachedProjectIds, failedProjects }
}

/** Detaches every member worktree of `projectId`; the worktrees themselves are kept. */
export async function detachProjectFromWork(args: {
  groupId: string
  projectId: string
  dependencies: Pick<WorkMembershipDependencies, 'worktrees' | 'bindWorktreeToWork'>
}): Promise<boolean> {
  const members = selectWorkMemberWorktrees(args.dependencies.worktrees, args.groupId).filter(
    (worktree) => worktree.repoId === args.projectId
  )
  let ok = true
  for (const member of members) {
    try {
      await args.dependencies.bindWorktreeToWork(member.id, null)
    } catch (error) {
      console.error('Failed to detach a worktree from its Work:', error)
      ok = false
    }
  }
  return ok
}
