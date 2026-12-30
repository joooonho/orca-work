import type { WorktreeGroupBy } from './worktree-list-groups'

/**
 * `'work'` groups the sidebar by Project Group ("일"/Work) — the unit that binds
 * several projects to one document folder. It reuses repo grouping's row shape
 * (project sections, worktree cards, project-header actions) and differs only in
 * how the Project Group tree is entered; the predicates below name which of the
 * two behaviors each decision site wants.
 */

/** Rows are built from repo sections: project headers, worktree cards, imported/inbox cards. */
export function usesRepoSectionRows(groupBy: WorktreeGroupBy): boolean {
  return groupBy === 'repo' || groupBy === 'work'
}

/** The Project Group tree wraps the repo sections instead of listing them flat. */
export function usesProjectGroupTree(groupBy: WorktreeGroupBy): boolean {
  return groupBy === 'repo' || groupBy === 'work'
}

/**
 * Work mode is the Project Group view, so a group's document folder belongs in
 * the tree even for manual groups created without a `parentPath` on disk. Repo
 * mode keeps its existing folder-scan-only rule.
 */
export function showsFolderWorkspacesWithoutParentPath(groupBy: WorktreeGroupBy): boolean {
  return groupBy === 'work'
}

/**
 * Work membership lives on worktrees (`Worktree.projectGroupId`), so a repo can
 * serve several Works; repo mode keeps upstream's folder groups keyed by
 * `Repo.projectGroupId`. The two mechanisms are never mixed.
 */
export function groupsByWorktreeMembership(groupBy: WorktreeGroupBy): boolean {
  return groupBy === 'work'
}
