import {
  isPassiveCompletedHibernationEvidence,
  type SleepingAgentSessionRecord
} from '../../shared/agent-session-resume'
import { PTY_SESSION_ID_SEPARATOR } from '../../shared/pty-session-id-format'
import { parseAppSshPtyId } from '../../shared/ssh-pty-id'
import { parsePaneKey } from '../../shared/stable-pane-id'
import type { WorkspaceSessionState } from '../../shared/types'
import { isWslHookRelayConnectionId } from '../../shared/wsl-hook-relay-contract'

export type HydratedAgentStatus = {
  paneKey: string
  worktreeId?: string
  connectionId: string | null
}

type SavedSession = Pick<
  WorkspaceSessionState,
  'tabsByWorktree' | 'terminalLayoutsByTabId' | 'sleepingAgentSessionsByPaneKey'
>

export type DeadAgentEvidence = {
  statuses: readonly HydratedAgentStatus[]
  /** The local host's saved session: which PTY each pane was bound to. */
  localSession: SavedSession
  /** Saved sessions of SSH hosts and paired runtimes; their panes are never judged here. */
  remoteSessions: readonly SavedSession[]
  /** PTYs the daemon reported alive before any restored pane could spawn. */
  livePtyIds: ReadonlySet<string>
  isRemoteWorktree: (worktreeId: string) => boolean
}

/** Whether the pane's saved agent session still explains a status with no process behind it. */
function isAwaitingResume(record: SleepingAgentSessionRecord | undefined): boolean {
  if (!record) {
    return false
  }
  // Why: live/quit records are what the pane's cold restore reopens. A worktree slept mid-turn reopens from its record
  // in a new tab, and replaying its old status would rewrite that record, so it is not protected here.
  return (
    isPassiveCompletedHibernationEvidence(record) ||
    record.origin === 'live' ||
    record.origin === 'quit'
  )
}

type SavedTab = {
  worktreeId: string
  tabPtyId: string | null
  ptyIdsByLeafId: Record<string, string>
}

function indexSavedTabs(session: SavedSession): Map<string, SavedTab> {
  const savedTabs = new Map<string, SavedTab>()
  for (const [worktreeId, tabs] of Object.entries(session.tabsByWorktree ?? {})) {
    for (const tab of tabs) {
      savedTabs.set(tab.id, {
        worktreeId,
        tabPtyId: tab.ptyId,
        ptyIdsByLeafId: session.terminalLayoutsByTabId?.[tab.id]?.ptyIdsByLeafId ?? {}
      })
    }
  }
  return savedTabs
}

/** Why not parsePtySessionId: it only knows worktree ids, and folder workspaces mint `folder:<id>@@…` PTYs too. */
function workspaceIdOfPty(ptyId: string): string | null {
  const separatorIndex = ptyId.lastIndexOf(PTY_SESSION_ID_SEPARATOR)
  return separatorIndex > 0 ? ptyId.slice(0, separatorIndex) : null
}

function isRemotePtyId(ptyId: string): boolean {
  return ptyId.startsWith('remote:') || parseAppSshPtyId(ptyId) !== null
}

/** Panes whose hydrated status names an agent that provably has no process anymore (54, defect G). */
export function findDeadAgentPaneKeys(evidence: DeadAgentEvidence): string[] {
  const { localSession, remoteSessions, livePtyIds } = evidence
  const savedTabs = indexSavedTabs(localSession)
  const remoteTabIds = new Set(
    remoteSessions.flatMap((session) => [...indexSavedTabs(session).keys()])
  )
  const savedPtyIds = new Set(
    [...savedTabs.values()].flatMap((tab) => [tab.tabPtyId, ...Object.values(tab.ptyIdsByLeafId)])
  )
  const unclaimedLiveWorktreeIds = [...livePtyIds]
    .filter((ptyId) => !savedPtyIds.has(ptyId))
    .map(workspaceIdOfPty)

  const isDead = (status: HydratedAgentStatus): boolean => {
    const pane = parsePaneKey(status.paneKey)
    // Why: WSL panes report through a relay but their PTYs live in the local daemon.
    const isRelayed = status.connectionId && !isWslHookRelayConnectionId(status.connectionId)
    if (!pane || isRelayed || remoteTabIds.has(pane.tabId)) {
      return false
    }
    if (isAwaitingResume(localSession.sleepingAgentSessionsByPaneKey?.[status.paneKey])) {
      return false
    }
    const saved = savedTabs.get(pane.tabId)
    const worktreeId = saved?.worktreeId ?? status.worktreeId
    if (worktreeId && evidence.isRemoteWorktree(worktreeId)) {
      return false
    }
    const ptyId = saved?.ptyIdsByLeafId[pane.leafId] ?? saved?.tabPtyId
    if (ptyId && (livePtyIds.has(ptyId) || isRemotePtyId(ptyId))) {
      return false
    }
    // Why: a live PTY no saved pane claims may be this pane's, spawned just before a crash; unknown is not dead.
    return !unclaimedLiveWorktreeIds.some(
      (unclaimed) => !unclaimed || !worktreeId || unclaimed === worktreeId
    )
  }
  return evidence.statuses.filter(isDead).map((status) => status.paneKey)
}

export type StartupDeadAgentSweepDeps = {
  /** null when any daemon could not be asked: an empty list and an unknown list are different answers. */
  listLivePtyIds: () => Promise<ReadonlySet<string> | null>
  hydratedStatuses: () => readonly HydratedAgentStatus[]
  localSession: () => SavedSession
  remoteSessions: () => readonly SavedSession[]
  isRemoteWorktree: (worktreeId: string) => boolean
  dropDeadAgentStatuses: (paneKeys: readonly string[]) => void
}

/**
 * Drops last-status rows of agents that died while the app was closed.
 * Why two halves: the daemon and the hook server start in parallel, and neither may wait for the other.
 * The PTY list must be read before restored panes spawn, because a cold restore reuses the dead PTY's id.
 */
export class StartupDeadAgentSweep {
  private livePtyIds: ReadonlySet<string> | null = null
  private statusesHydrated = false

  constructor(private readonly deps: StartupDeadAgentSweepDeps) {}

  async onDaemonReady(): Promise<void> {
    try {
      this.livePtyIds = await this.deps.listLivePtyIds()
    } catch (error) {
      console.warn('[agent-hooks] keeping restored agent statuses: PTY listing failed', error)
      return
    }
    this.sweepWhenBothReady()
  }

  onStatusesHydrated(): void {
    this.statusesHydrated = true
    this.sweepWhenBothReady()
  }

  private sweepWhenBothReady(): void {
    if (!this.livePtyIds || !this.statusesHydrated) {
      return
    }
    try {
      const deadPaneKeys = findDeadAgentPaneKeys({
        statuses: this.deps.hydratedStatuses(),
        localSession: this.deps.localSession(),
        remoteSessions: this.deps.remoteSessions(),
        livePtyIds: this.livePtyIds,
        isRemoteWorktree: this.deps.isRemoteWorktree
      })
      if (deadPaneKeys.length > 0) {
        this.deps.dropDeadAgentStatuses(deadPaneKeys)
      }
    } catch (error) {
      // Why: a stale row is cosmetic; failing terminal startup over it is not.
      console.warn('[agent-hooks] failed to sweep dead agent statuses', error)
    }
  }
}
