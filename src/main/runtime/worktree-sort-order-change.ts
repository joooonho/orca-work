import type { WorktreeMeta } from '../../shared/types'

/** True when stored sort orders do not already rank `orderedIds` strictly first-to-last. */
export function isWorktreeSortOrderChanged(
  orderedIds: readonly string[],
  getMeta: (worktreeId: string) => Pick<WorktreeMeta, 'sortOrder'> | undefined
): boolean {
  let previous = Number.POSITIVE_INFINITY
  for (const id of orderedIds) {
    const sortOrder = getMeta(id)?.sortOrder
    // Why: ties fall back to label order when read, so they do not record this order.
    if (typeof sortOrder !== 'number' || !Number.isFinite(sortOrder) || sortOrder >= previous) {
      return true
    }
    previous = sortOrder
  }
  return false
}
