import { useEffect } from 'react'
import { useAppStore } from '@/store'
import { activateTabAndFocusPane } from '@/lib/activate-tab-and-focus-pane'
import { buildDashboardSnapshot } from '../dashboard/build-dashboard-snapshot'
import { dashboardSnapshotInputsChanged } from '../dashboard/useDashboardPopoutBridge'
import { parseWorkspaceKey } from '../../../../shared/workspace-scope'
import {
  buildDesktopPetSnapshot,
  desktopPetSnapshotSignature,
  type DesktopPetSnapshot
} from '../../../../shared/desktop-pet-snapshot'

// Why: the pet is a glanceable summary; ~1 update/sec keeps the cross-worktree
// rebuild off the hot path and the IPC payload trickle tiny.
export const DESKTOP_PET_PUBLISH_INTERVAL_MS = 1000

export function computeDesktopPetSnapshot(now: number): DesktopPetSnapshot {
  return buildDesktopPetSnapshot(
    buildDashboardSnapshot(useAppStore.getState(), now, {
      world: { roomSends: [] }
    })
  )
}

/**
 * Runs in the MAIN window. While the desktop pet is enabled: open its window,
 * publish a compact agent summary (throttled, deduped), and route the pet's
 * click-to-focus requests into this window.
 */
export function useDesktopPetBridge(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) {
      return
    }
    void window.api.desktopPet?.ensureOpen()
    return window.api.desktopPet?.onRevealAgent((args) => {
      const scope = parseWorkspaceKey(args.worktreeId)
      if (scope?.type === 'folder') {
        useAppStore.getState().setActiveFolderWorkspace(scope.folderWorkspaceId)
      } else {
        useAppStore.getState().setActiveWorktree(args.worktreeId)
      }
      activateTabAndFocusPane(args.tabId, args.leafId, {
        flashFocusedPane: true
      })
      const paneKey = (args as { paneKey?: unknown }).paneKey
      if (typeof paneKey === 'string') {
        // Opening the tab from the pet marks a finished agent as seen.
        useAppStore.getState().acknowledgeAgents([paneKey])
      }
    })
  }, [enabled])

  useEffect(() => {
    if (!enabled || !window.api.desktopPet) {
      return
    }
    let disposed = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let lastAt = 0
    let lastSignature = ''

    const publish = (force: boolean): void => {
      if (disposed) {
        return
      }
      lastAt = Date.now()
      const snapshot = computeDesktopPetSnapshot(lastAt)
      const signature = desktopPetSnapshotSignature(snapshot)
      if (!force && signature === lastSignature) {
        return
      }
      lastSignature = signature
      void window.api.desktopPet.publish(snapshot)
    }
    const schedule = (): void => {
      if (timer || disposed) {
        return
      }
      const wait = Math.max(0, DESKTOP_PET_PUBLISH_INTERVAL_MS - (Date.now() - lastAt))
      timer = setTimeout(() => {
        timer = null
        publish(false)
      }, wait)
    }
    const unsubscribe = useAppStore.subscribe((state, previous) => {
      if (dashboardSnapshotInputsChanged(state, previous)) {
        schedule()
      }
    })
    const offRequested = window.api.desktopPet.onSnapshotRequested(() => publish(true))
    publish(true)
    return () => {
      disposed = true
      unsubscribe()
      offRequested?.()
      if (timer) {
        clearTimeout(timer)
      }
    }
  }, [enabled])
}
