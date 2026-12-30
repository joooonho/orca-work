import {
  normalizeTaskSourceStripOrder,
  type TaskSourceStripItem
} from '../../../shared/task-providers'
import type { TaskProvider } from '../../../shared/types'
import { orderVisibleStripItems } from './task-source-strip-order'

/**
 * The strip item the Tasks page opens to when the caller named no source, or null
 * when the caller named one. Resolved during state initialization rather than in a
 * post-mount effect: opening the wrong body first mounts that source's list and
 * fires its fetch, only for the correct one to replace it a render later.
 */
export function resolveInitialStripItem(input: {
  requestedTaskSource: TaskProvider | null | undefined
  savedStripOrder: unknown
  visibleTaskProviders: readonly TaskProvider[]
}): TaskSourceStripItem | null {
  if (input.requestedTaskSource) {
    return null
  }
  const leftmost = orderVisibleStripItems(
    normalizeTaskSourceStripOrder(input.savedStripOrder),
    input.visibleTaskProviders
  )[0]
  return leftmost ?? null
}
