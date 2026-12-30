import { normalizeRuntimePathForComparison } from './cross-platform-path'
import type { FolderWorkspace } from './types'
import { folderWorkspaceKey, parseWorkspaceKey } from './workspace-scope'

/** Fake repo id folder workspaces carry so worktree-shaped consumers can group them. */
export const FOLDER_WORKSPACE_REPO_ID_PREFIX = 'folder-workspace:'

export function isFolderWorkspaceRepoId(repoId: string): boolean {
  return repoId.startsWith(FOLDER_WORKSPACE_REPO_ID_PREFIX)
}

export function isFolderWorkspaceWorkspaceId(workspaceId: string | null | undefined): boolean {
  return parseWorkspaceKey(workspaceId ?? '')?.type === 'folder'
}

export function getFolderWorkspaceIdFromWorkspaceId(
  workspaceId: string | null | undefined
): string | null {
  const parsed = parseWorkspaceKey(workspaceId ?? '')
  return parsed?.type === 'folder' ? parsed.folderWorkspaceId : null
}

/**
 * Matches a folder workspace against the same selector grammar git worktrees use
 * (`id:` / `name:` / `path:` / bare). Branch and issue selectors have no folder
 * equivalent, so they never match.
 */
export function findFolderWorkspaceBySelector(
  folderWorkspaces: readonly FolderWorkspace[],
  selector: string
): FolderWorkspace[] {
  const matchId = (workspace: FolderWorkspace, value: string): boolean =>
    folderWorkspaceKey(workspace.id) === value || workspace.id === value
  const matchPath = (workspace: FolderWorkspace, value: string): boolean =>
    normalizeRuntimePathForComparison(workspace.folderPath) ===
    normalizeRuntimePathForComparison(value)

  if (selector.startsWith('id:')) {
    const value = selector.slice(3)
    return folderWorkspaces.filter((workspace) => matchId(workspace, value))
  }
  if (selector.startsWith('path:')) {
    const value = selector.slice(5)
    return folderWorkspaces.filter((workspace) => matchPath(workspace, value))
  }
  if (selector.startsWith('name:')) {
    const value = selector.slice(5)
    return folderWorkspaces.filter((workspace) => workspace.name === value)
  }
  if (selector.startsWith('branch:') || selector.startsWith('issue:')) {
    return []
  }
  return folderWorkspaces.filter(
    (workspace) => matchId(workspace, selector) || matchPath(workspace, selector)
  )
}
