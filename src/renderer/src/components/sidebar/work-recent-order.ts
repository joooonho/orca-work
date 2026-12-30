import type { FolderWorkspace, ProjectGroup, Worktree } from '../../../../shared/types'
import { compareLnbSiblings } from '../../../../shared/work-lnb-order'
import { folderWorkspaceKey } from '../../../../shared/workspace-scope'

/** Per-Work inputs for the 'recent' Work order, computed over the Work's whole subtree. */
export type WorkRecentInfo = {
  /** Some member worktree or folder workspace has a live agent (working or waiting on the user). */
  hasLiveAgent: boolean
  /** Max lastActivityAt across member worktrees/folder workspaces; -Infinity when none. */
  lastActivityAt: number
}

/**
 * Collect each Work's recency inputs. A parent Work inherits its children's
 * activity so a busy child keeps its parent near the top among siblings.
 */
export function buildWorkRecentInfo(
  projectGroups: readonly ProjectGroup[],
  worktrees: readonly Worktree[],
  folderWorkspaces: readonly FolderWorkspace[],
  liveAgentWorktreeIds: ReadonlySet<string>,
  repoMap?: ReadonlyMap<string, { projectGroupId?: string | null }>
): Map<string, WorkRecentInfo> {
  const own = new Map<string, WorkRecentInfo>()
  const touch = (groupId: string, ts: number, live: boolean): void => {
    const info = own.get(groupId) ?? { hasLiveAgent: false, lastActivityAt: -Infinity }
    if (ts > info.lastActivityAt) {
      info.lastActivityAt = ts
    }
    info.hasLiveAgent ||= live
    own.set(groupId, info)
  }
  for (const worktree of worktrees) {
    // Why: Work mode binds worktrees directly; repo mode binds through the repo.
    const groupId = worktree.projectGroupId ?? repoMap?.get(worktree.repoId)?.projectGroupId
    if (worktree.isArchived || !groupId) {
      continue
    }
    touch(groupId, worktree.lastActivityAt, liveAgentWorktreeIds.has(worktree.id))
  }
  for (const workspace of folderWorkspaces) {
    if (workspace.isArchived) {
      continue
    }
    touch(
      workspace.projectGroupId,
      workspace.lastActivityAt,
      liveAgentWorktreeIds.has(folderWorkspaceKey(workspace.id))
    )
  }

  const childrenByParent = new Map<string, string[]>()
  const ids = new Set(projectGroups.map((group) => group.id))
  for (const group of projectGroups) {
    if (group.parentGroupId && ids.has(group.parentGroupId)) {
      const list = childrenByParent.get(group.parentGroupId) ?? []
      list.push(group.id)
      childrenByParent.set(group.parentGroupId, list)
    }
  }
  const result = new Map<string, WorkRecentInfo>()
  const resolve = (groupId: string, seen: Set<string>): WorkRecentInfo => {
    const cached = result.get(groupId)
    if (cached) {
      return cached
    }
    const base = own.get(groupId)
    const info: WorkRecentInfo = {
      hasLiveAgent: base?.hasLiveAgent ?? false,
      lastActivityAt: base?.lastActivityAt ?? -Infinity
    }
    seen.add(groupId)
    for (const childId of childrenByParent.get(groupId) ?? []) {
      if (seen.has(childId)) {
        continue // Why: guard against corrupt parent cycles.
      }
      const child = resolve(childId, seen)
      info.hasLiveAgent ||= child.hasLiveAgent
      info.lastActivityAt = Math.max(info.lastActivityAt, child.lastActivityAt)
    }
    result.set(groupId, info)
    return info
  }
  for (const group of projectGroups) {
    resolve(group.id, new Set())
  }
  return result
}

/**
 * 'recent' Work comparator: live-agent tier first, then latest activity desc,
 * Works without activity last; ties fall back to the manual LNB order.
 */
export function compareWorksByRecent(
  left: ProjectGroup,
  right: ProjectGroup,
  infoById: ReadonlyMap<string, WorkRecentInfo>
): number {
  const a = infoById.get(left.id)
  const b = infoById.get(right.id)
  const aLive = a?.hasLiveAgent ?? false
  const bLive = b?.hasLiveAgent ?? false
  if (aLive !== bLive) {
    return aLive ? -1 : 1
  }
  const aTs = a?.lastActivityAt ?? -Infinity
  const bTs = b?.lastActivityAt ?? -Infinity
  const aHas = Number.isFinite(aTs) && aTs > 0
  const bHas = Number.isFinite(bTs) && bTs > 0
  if (aHas !== bHas) {
    return aHas ? -1 : 1
  }
  if (aHas && aTs !== bTs) {
    return bTs - aTs
  }
  return compareLnbSiblings(left, right)
}

/**
 * Snapshot the 'recent' order as a rank map (lower = earlier). WorktreeList
 * freezes this snapshot between debounced sort epochs and while hovered, so the
 * row builder never reorders Works from live activity on its own.
 */
export function computeWorkRecentRanks(
  projectGroups: readonly ProjectGroup[],
  infoById: ReadonlyMap<string, WorkRecentInfo>
): Map<string, number> {
  const sorted = [...projectGroups].sort((left, right) =>
    compareWorksByRecent(left, right, infoById)
  )
  return new Map(sorted.map((group, index) => [group.id, index]))
}

/** Sibling comparator for buildRows: frozen rank when known, manual order otherwise. */
export function compareWorksWithRanks(
  left: ProjectGroup,
  right: ProjectGroup,
  ranks: ReadonlyMap<string, number> | null | undefined
): number {
  if (ranks) {
    const a = ranks.get(left.id)
    const b = ranks.get(right.id)
    if (a !== undefined && b !== undefined) {
      return a - b
    }
    if (a !== undefined || b !== undefined) {
      // Why: a Work created since the last snapshot goes after ranked ones until the next epoch.
      return a !== undefined ? -1 : 1
    }
  }
  return compareLnbSiblings(left, right)
}
