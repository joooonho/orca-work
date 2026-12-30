import { FOLDER_WORKSPACE_PATH_STATUS_TTL_MS } from '../../../shared/folder-workspace-path-status'
import {
  areFolderWorkspacePathStatusesEqual,
  type FolderWorkspacePathStatusCacheEntry
} from '@/store/slices/folder-workspace-path-status-write-batch'

type StatusCache = Record<string, FolderWorkspacePathStatusCacheEntry>

function areStatusCachesVisiblyEqual(previous: StatusCache, next: StatusCache): boolean {
  const keys = Object.keys(next)
  if (keys.length !== Object.keys(previous).length) {
    return false
  }
  const now = Date.now()
  return keys.every((key) => {
    const before = previous[key]
    const after = next[key]
    if (before === after) {
      return true
    }
    return (
      before !== undefined &&
      before.requestSnapshot === after.requestSnapshot &&
      areFolderWorkspacePathStatusesEqual(before.status, after.status) &&
      // Why: an expired entry already reads as unknown, so its refresh is a visible change.
      now - before.checkedAt < FOLDER_WORKSPACE_PATH_STATUS_TTL_MS
    )
  })
}

/** Keeps the previous reference while a store update only renews `checkedAt`. */
export function createVisibleFolderWorkspacePathStatusesSelector(): (
  statuses: StatusCache
) => StatusCache {
  let latest: StatusCache | null = null
  let visible: StatusCache | null = null
  return (statuses) => {
    if (visible === null || latest === null) {
      visible = statuses
    } else if (statuses !== latest && !areStatusCachesVisiblyEqual(latest, statuses)) {
      visible = statuses
    }
    latest = statuses
    return visible
  }
}
