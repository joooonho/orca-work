import { useEffect, useState } from 'react'
import { useAppStore } from '@/store'
import { FOLDER_WORKSPACE_PATH_STATUS_TTL_MS } from '../../../shared/folder-workspace-path-status'

type FolderWorkspacePathStatusCacheClockEntry = {
  checkedAt: number
}

type CacheClockEntries = Record<string, FolderWorkspacePathStatusCacheClockEntry>

export function useFolderWorkspacePathStatusCacheExpiryTick(entries: CacheClockEntries): number {
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let timeout: number | undefined
    let lastCheckedAt = Date.now()

    const scheduleNextExpiry = (current: CacheClockEntries): void => {
      let nextDelayMs = Number.POSITIVE_INFINITY
      for (const entry of Object.values(current)) {
        const delayMs = entry.checkedAt + FOLDER_WORKSPACE_PATH_STATUS_TTL_MS - lastCheckedAt
        if (delayMs > 0) {
          nextDelayMs = Math.min(nextDelayMs, delayMs)
        }
      }
      if (Number.isFinite(nextDelayMs)) {
        timeout = window.setTimeout(handleExpiry, nextDelayMs + 1)
      }
    }

    const handleExpiry = (): void => {
      // Why: `entries` keeps its reference across checkedAt-only renewals, so read live expiry times.
      const current = useAppStore.getState().folderWorkspacePathStatuses
      const now = Date.now()
      const hasNewlyExpired = Object.values(current).some((entry) => {
        const expiresAt = entry.checkedAt + FOLDER_WORKSPACE_PATH_STATUS_TTL_MS
        return expiresAt > lastCheckedAt && expiresAt <= now
      })
      lastCheckedAt = now
      if (hasNewlyExpired) {
        setTick((value) => value + 1)
      }
      scheduleNextExpiry(current)
    }

    scheduleNextExpiry(entries)
    return () => window.clearTimeout(timeout)
  }, [entries])

  return tick
}
