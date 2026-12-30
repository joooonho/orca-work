import { useEffect } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { runAgentWorldCommand } from './agent-world-command-runner'
import { useAppStore, type AppState } from '@/store'
import { activateTabAndFocusPane } from '@/lib/activate-tab-and-focus-pane'
import { buildDashboardSnapshot, type DashboardSnapshotState } from './build-dashboard-snapshot'
import { rememberRoomSend } from './build-dashboard-world-extras'
import { parseWorkspaceKey } from '../../../../shared/workspace-scope'
import type { DashboardWorkRoomSend } from '../../../../shared/dashboard-snapshot'

// Why: cap snapshot rebuilds during bursts of agent-status pings. The board is a
// glanceable surface, so ~4 updates/sec is plenty and keeps the cross-worktree
// rebuild off the hot path.
const PUBLISH_THROTTLE_MS = 250

type DashboardSnapshotWatchState = DashboardSnapshotState & Pick<AppState, 'agentStatusEpoch'>

export function dashboardSnapshotInputsChanged(
  state: DashboardSnapshotWatchState,
  previousState: DashboardSnapshotWatchState
): boolean {
  return (
    state.repos !== previousState.repos ||
    state.worktreesByRepo !== previousState.worktreesByRepo ||
    state.tabsByWorktree !== previousState.tabsByWorktree ||
    state.agentStatusByPaneKey !== previousState.agentStatusByPaneKey ||
    state.retainedAgentsByPaneKey !== previousState.retainedAgentsByPaneKey ||
    state.migrationUnsupportedByPtyId !== previousState.migrationUnsupportedByPtyId ||
    state.runtimeAgentOrchestrationByPaneKey !== previousState.runtimeAgentOrchestrationByPaneKey ||
    state.terminalLayoutsByTabId !== previousState.terminalLayoutsByTabId ||
    state.ptyIdsByTabId !== previousState.ptyIdsByTabId ||
    state.runtimePaneTitlesByTabId !== previousState.runtimePaneTitlesByTabId ||
    state.acknowledgedAgentsByPaneKey !== previousState.acknowledgedAgentsByPaneKey ||
    // Why: Agent World lays floors out by Work membership and document folders.
    state.projectGroups !== previousState.projectGroups ||
    state.folderWorkspaces !== previousState.folderWorkspaces ||
    // Why: freshness can change a bucket without replacing any backing map.
    state.agentStatusEpoch !== previousState.agentStatusEpoch
  )
}

/**
 * Runs in the MAIN window (mount once in App). Two responsibilities:
 *  1. While the pop-out dashboard is open, derive the snapshot from the live
 *     store and publish it to the main process (which relays it to the popout).
 *     Does nothing while the popout is closed, so it's free in the common case.
 *  2. Handle click-to-focus reveal requests forwarded from the popout: activate
 *     the agent's worktree and focus its pane in this (main) window.
 */
export function useDashboardPopoutBridge(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) {
      return
    }
    return window.api.dashboard.onRevealAgent((args) => {
      const scope = parseWorkspaceKey(args.worktreeId)
      if (scope?.type === 'folder') {
        // Agent World reveals PM sessions, which live in a Work's document folder.
        useAppStore.getState().setActiveFolderWorkspace(scope.folderWorkspaceId)
      } else {
        useAppStore.getState().setActiveWorktree(args.worktreeId)
      }
      activateTabAndFocusPane(args.tabId, args.leafId, { flashFocusedPane: true })
    })
  }, [enabled])

  // Agent World commands (send instruction, interrupt, new session) relayed from the popout.
  useEffect(() => {
    if (!enabled) {
      return
    }
    return window.api.dashboard.onWorldCommand?.((command) => {
      void runAgentWorldCommand(command).catch(() => {
        toast.error(translate('agentWorld.command.failed', 'The Agent World command failed.'))
      })
    })
  }, [enabled])

  // Opening a card's terminal dialog in the popout acks the agent here — the
  // same ack the sidebar's bold/mute treatment reads, keeping both in lockstep.
  // ?. shields App mount from dev-HMR preload skew (preload updates only on
  // app restart).
  useEffect(() => {
    if (!enabled) {
      return
    }
    return window.api.dashboard.onAckAgent?.((paneKey) => {
      useAppStore.getState().acknowledgeAgents([paneKey])
    })
  }, [enabled])

  useEffect(() => {
    if (!enabled) {
      return
    }
    let open = false
    let disposed = false
    let unsubscribeStore: (() => void) | null = null
    let trailingTimer: ReturnType<typeof setTimeout> | null = null
    let lastPublishAt = 0
    let roomSends: DashboardWorkRoomSend[] = []

    const publishNow = (): void => {
      lastPublishAt = Date.now()
      const snapshot = buildDashboardSnapshot(useAppStore.getState(), lastPublishAt, {
        world: { roomSends }
      })
      void window.api.dashboard.publishSnapshot(snapshot)
    }

    // Leading + trailing throttle so the first change paints immediately and
    // bursts collapse into one trailing publish.
    const publishThrottled = (): void => {
      if (!open || disposed) {
        return
      }
      const elapsed = Date.now() - lastPublishAt
      if (elapsed >= PUBLISH_THROTTLE_MS) {
        if (trailingTimer) {
          clearTimeout(trailingTimer)
          trailingTimer = null
        }
        publishNow()
        return
      }
      if (!trailingTimer) {
        trailingTimer = setTimeout(() => {
          trailingTimer = null
          if (open && !disposed) {
            publishNow()
          }
        }, PUBLISH_THROTTLE_MS - elapsed)
      }
    }

    const setOpen = (next: boolean): void => {
      if (next === open || disposed) {
        return
      }
      open = next
      if (open) {
        if (!unsubscribeStore) {
          unsubscribeStore = useAppStore.subscribe((state, previousState) => {
            // Why: unrelated high-frequency store writes must not rebuild a cross-worktree snapshot.
            if (dashboardSnapshotInputsChanged(state, previousState)) {
              publishThrottled()
            }
          })
        }
        publishNow()
      } else {
        unsubscribeStore?.()
        unsubscribeStore = null
        if (trailingTimer) {
          clearTimeout(trailingTimer)
          trailingTimer = null
        }
      }
    }

    const offOpenChanged = window.api.dashboard.onPopoutOpenChanged((next) => setOpen(next))
    // ?. for the same preload-skew reason as onAckAgent above.
    const offRoomSends = window.api.workRoomSends?.onChanged?.((event) => {
      roomSends = rememberRoomSend(roomSends, {
        id: event.send.id,
        workId: event.groupId,
        roomLabel: event.send.room.label,
        state: event.send.state,
        at: event.send.createdAt
      })
      publishThrottled()
    })
    // Popout mount asks for a fresh snapshot (its cached one may be stale).
    const offRequested = window.api.dashboard.onSnapshotRequested(() => {
      if (open) {
        publishNow()
      }
    })
    // Recover the open state when the main window (re)mounts while a pop-out is
    // already open — e.g. after a renderer reload.
    void window.api.dashboard.getPopoutOpen().then((isOpen) => {
      if (!disposed && isOpen) {
        setOpen(true)
      }
    })

    return () => {
      disposed = true
      offOpenChanged?.()
      offRequested?.()
      offRoomSends?.()
      unsubscribeStore?.()
      if (trailingTimer) {
        clearTimeout(trailingTimer)
      }
    }
  }, [enabled])
}
