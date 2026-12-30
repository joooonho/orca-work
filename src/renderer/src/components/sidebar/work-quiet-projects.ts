import type { Worktree } from '../../../../shared/types'

/** Most recently active projects a Work keeps on screen before folding the rest. */
export const WORK_RECENT_PROJECT_LIMIT = 3

/**
 * Toggle key for a Work's quiet-projects row. Present in `collapsedGroups` means
 * EXPANDED, like HIDDEN_PROJECTS_ROW_KEY: quiet projects start folded.
 */
export function getWorkQuietProjectsRowKey(workGroupId: string): string {
  return `work-quiet-projects:${workGroupId}`
}

function getLatestActivityAt(items: readonly Worktree[]): number {
  let latest = Number.NEGATIVE_INFINITY
  for (const worktree of items) {
    if (worktree.lastActivityAt > latest) {
      latest = worktree.lastActivityAt
    }
  }
  return latest
}

/**
 * Splits a Work's project sections into those that stay on screen and those
 * folded behind one row. A project stays when it is among the most recently
 * active, has an unread worktree, or the caller forces it (active worktree,
 * reveal target, in-flight create). Both halves keep the incoming order.
 */
export function splitQuietWorkProjects<T>(
  entries: readonly T[],
  getItems: (entry: T) => readonly Worktree[],
  isForcedVisible: (entry: T) => boolean
): { visible: T[]; quiet: T[] } {
  // Why: the fold row costs a row itself, so folding a single project saves nothing.
  if (entries.length <= WORK_RECENT_PROJECT_LIMIT + 1) {
    return { visible: [...entries], quiet: [] }
  }
  const latestActivityAt = entries.map((entry) => getLatestActivityAt(getItems(entry)))
  const recentIndexes = new Set(
    entries
      .map((_, index) => index)
      .sort((left, right) => latestActivityAt[right] - latestActivityAt[left] || left - right)
      .slice(0, WORK_RECENT_PROJECT_LIMIT)
  )
  const visible: T[] = []
  const quiet: T[] = []
  entries.forEach((entry, index) => {
    if (
      recentIndexes.has(index) ||
      getItems(entry).some((worktree) => worktree.isUnread) ||
      isForcedVisible(entry)
    ) {
      visible.push(entry)
    } else {
      quiet.push(entry)
    }
  })
  if (quiet.length < 2) {
    return { visible: [...entries], quiet: [] }
  }
  return { visible, quiet }
}
