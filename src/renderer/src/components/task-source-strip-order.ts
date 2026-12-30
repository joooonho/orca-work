import {
  normalizeTaskSourceStripOrder,
  WORK_STRIP_ITEM,
  type TaskSourceStripItem
} from '../../../shared/task-providers'
import type { TaskProvider } from '../../../shared/types'

/**
 * Applies the saved order to the items the strip can currently show, dropping
 * providers hidden by settings or unavailable on this machine. Work always
 * survives so it stays reachable with no provider configured.
 */
export function orderVisibleStripItems(
  order: readonly TaskSourceStripItem[],
  visibleProviders: readonly TaskProvider[]
): TaskSourceStripItem[] {
  return normalizeTaskSourceStripOrder(order).filter(
    (item) => item === WORK_STRIP_ITEM || visibleProviders.includes(item)
  )
}

/** Moves `moved` to the slot `target` occupies, keeping every other item's relative order. */
export function moveTaskSourceStripItem(
  order: readonly TaskSourceStripItem[],
  moved: TaskSourceStripItem,
  target: TaskSourceStripItem
): TaskSourceStripItem[] {
  const normalized = normalizeTaskSourceStripOrder(order)
  const from = normalized.indexOf(moved)
  const to = normalized.indexOf(target)
  if (from === -1 || to === -1 || from === to) {
    return normalized
  }

  const reordered = normalized.filter((item) => item !== moved)
  reordered.splice(to, 0, moved)
  return reordered
}
