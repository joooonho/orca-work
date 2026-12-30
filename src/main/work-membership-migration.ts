import type { PersistedState, ProjectGroup, Repo, WorktreeMeta } from '../shared/types'
import { WORKTREE_ID_SEPARATOR } from '../shared/pty-session-id-format'

/**
 * A Work's members used to be repos (`Repo.projectGroupId`); they are now
 * worktrees (`WorktreeMeta.projectGroupId`) so one repo can serve several Works.
 * Existing Works keep their main checkout as the member, so nothing changes on
 * disk or in where their worker terminals start. Folder-scan groups (those with
 * a `parentPath`) are untouched: they still group by repo.
 */
export function isWorkProjectGroup(group: Pick<ProjectGroup, 'parentPath'>): boolean {
  return !group.parentPath
}

export function mainCheckoutWorktreeId(repo: Pick<Repo, 'id' | 'path'>): string {
  return `${repo.id}${WORKTREE_ID_SEPARATOR}${repo.path}`
}

export function migrateWorkMembershipToWorktrees(
  state: Pick<
    PersistedState,
    'repos' | 'projectGroups' | 'worktreeMeta' | 'workMembershipMigratedToWorktrees'
  >,
  createDefaultMeta: () => WorktreeMeta
): boolean {
  if (state.workMembershipMigratedToWorktrees) {
    return false
  }
  const workGroupIds = new Set(
    state.projectGroups.filter(isWorkProjectGroup).map((group) => group.id)
  )
  state.worktreeMeta ??= {}
  for (const repo of state.repos) {
    if (!repo.projectGroupId || !workGroupIds.has(repo.projectGroupId)) {
      continue
    }
    if (repo.kind === 'folder') {
      // Why: folder projects have no worktrees to bind; they simply leave the Work.
      repo.projectGroupId = null
      continue
    }
    const worktreeId = mainCheckoutWorktreeId(repo)
    const meta = state.worktreeMeta[worktreeId] ?? createDefaultMeta()
    state.worktreeMeta[worktreeId] = { ...meta, projectGroupId: repo.projectGroupId }
    repo.projectGroupId = null
  }
  state.workMembershipMigratedToWorktrees = true
  return true
}
