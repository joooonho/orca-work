import type { FolderWorkspacePathStatus } from '../../../../shared/folder-workspace-path-status'

export const FOLDER_WORKSPACE_PATH_STATUS_WRITE_WINDOW_MS = 100

export type FolderWorkspacePathStatusCacheEntry = {
  status: FolderWorkspacePathStatus
  checkedAt: number
  requestSnapshot: string
}

type StatusCache = Record<string, FolderWorkspacePathStatusCacheEntry>
type StatusCacheState = { folderWorkspacePathStatuses: StatusCache }

type PendingWrite<TState> = {
  entry: FolderWorkspacePathStatusCacheEntry
  isCurrent: (state: TState) => boolean
  cacheAtResponse: StatusCache
}

export function areFolderWorkspacePathStatusesEqual(
  a: FolderWorkspacePathStatus,
  b: FolderWorkspacePathStatus
): boolean {
  return a.path === b.path && a.exists === b.exists && a.reason === b.reason
}

/** The first response lands immediately; the rest of a burst lands once per window. */
export function createFolderWorkspacePathStatusWriteBatch<TState extends StatusCacheState>(
  get: () => TState,
  set: (update: (state: TState) => TState | StatusCacheState) => void
): (
  cacheKey: string,
  entry: FolderWorkspacePathStatusCacheEntry,
  isCurrent: (state: TState) => boolean
) => Promise<void> {
  let pending = new Map<string, PendingWrite<TState>>()
  let waiters: (() => void)[] = []
  let windowTimer: ReturnType<typeof setTimeout> | null = null

  const flush = (): void => {
    const writes = pending
    const settled = waiters
    pending = new Map()
    waiters = []
    windowTimer = setTimeout(() => {
      windowTimer = null
      if (pending.size > 0) {
        flush()
      }
    }, FOLDER_WORKSPACE_PATH_STATUS_WRITE_WINDOW_MS)
    try {
      set((state) => {
        const cache = state.folderWorkspacePathStatuses
        const next = { ...cache }
        let changed = false
        for (const [cacheKey, { entry, isCurrent, cacheAtResponse }] of writes) {
          // Why: a cache reset after the response would have wiped an unbatched write too.
          if (cacheAtResponse !== cache || !isCurrent(state)) {
            continue
          }
          const previous = cache[cacheKey]
          next[cacheKey] =
            previous && areFolderWorkspacePathStatusesEqual(previous.status, entry.status)
              ? { ...entry, status: previous.status }
              : entry
          changed = true
        }
        return changed ? { folderWorkspacePathStatuses: next } : state
      })
    } finally {
      settled.forEach((resolve) => resolve())
    }
  }

  return (cacheKey, entry, isCurrent) => {
    const state = get()
    if (!isCurrent(state)) {
      return Promise.resolve()
    }
    return new Promise((resolve) => {
      pending.set(cacheKey, {
        entry,
        isCurrent,
        cacheAtResponse: state.folderWorkspacePathStatuses
      })
      waiters.push(resolve)
      if (windowTimer === null) {
        flush()
      }
    })
  }
}
