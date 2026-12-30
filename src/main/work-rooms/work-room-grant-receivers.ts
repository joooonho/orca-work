import type { SleepingAgentSessionRecord } from '../../shared/agent-session-resume'
import { parsePaneKey } from '../../shared/stable-pane-id'
import type { TerminalPaneLayoutNode, WorkspaceSessionState } from '../../shared/types'
import type { WorkRoomGrantReceiverState } from '../../shared/work-room-grant-views'
import type { WorkRoomGrantReceiver } from '../../shared/work-room-grants'

export type LiveGrantTerminal = { paneKey: string; handle: string; worktreeId: string | null }

/** What the main process can see of terminals and agents; the desktop wires the runtime, the hook server and the Store. */
export type GrantReceiverProbe = {
  liveTerminal: (ref: { paneKey?: string; handle?: string }) => LiveGrantTerminal | null
  /** The agent session (Claude `session_id`) each pane last reported through its hooks. */
  agentSessions: () => readonly { paneKey: string; sessionId: string }[]
  /** Persisted sessions: their tabs and layouts say which panes still exist, their records which agents sleep. */
  workspaceSessions: () => readonly Pick<
    WorkspaceSessionState,
    'tabsByWorktree' | 'terminalLayoutsByTabId' | 'sleepingAgentSessionsByPaneKey'
  >[]
}

export type ResolvedGrantReceiver =
  | { state: 'live'; terminal: LiveGrantTerminal }
  | { state: 'sleeping'; worktreeId: string }
  /** `closed`: its pane is gone from every saved layout and no hibernation record knows it. */
  | { state: 'absent'; closed: boolean }

export function receiverStateOf(resolved: ResolvedGrantReceiver): WorkRoomGrantReceiverState {
  return resolved.state
}

function hasLeaf(node: TerminalPaneLayoutNode | null | undefined, leafId: string): boolean {
  if (!node) {
    return false
  }
  return node.type === 'leaf'
    ? node.leafId === leafId
    : hasLeaf(node.first, leafId) || hasLeaf(node.second, leafId)
}

function sleepingRecords(probe: GrantReceiverProbe): SleepingAgentSessionRecord[] {
  return probe
    .workspaceSessions()
    .flatMap((session) => Object.values(session.sleepingAgentSessionsByPaneKey ?? {}))
}

function paneIsSaved(probe: GrantReceiverProbe, paneKey: string): boolean {
  const parsed = parsePaneKey(paneKey)
  if (!parsed) {
    return false
  }
  return probe.workspaceSessions().some((session) => {
    const tabSaved = Object.values(session.tabsByWorktree ?? {}).some((tabs) =>
      tabs.some((tab) => tab.id === parsed.tabId)
    )
    if (!tabSaved) {
      return false
    }
    const layout = session.terminalLayoutsByTabId?.[parsed.tabId]
    // Why: a tab saved before its layout was is still open; only a layout without the leaf means the split closed.
    return !layout?.root || hasLeaf(layout.root, parsed.leafId)
  })
}

/** The session a pane's agent reported, for remembering the receiver across a wake that opens a new pane. */
export function agentSessionIdForPane(probe: GrantReceiverProbe, paneKey: string): string | null {
  return probe.agentSessions().find((entry) => entry.paneKey === paneKey)?.sessionId ?? null
}

/**
 * Where a grant's agent is now. Its own pane first; then any live pane whose
 * agent reports the same session (a worktree wake opens a fresh tab); then a
 * hibernation record of either.
 */
export function resolveGrantReceiver(
  probe: GrantReceiverProbe,
  receiver: WorkRoomGrantReceiver
): ResolvedGrantReceiver {
  const own = probe.liveTerminal({ paneKey: receiver.paneKey })
  if (own) {
    return { state: 'live', terminal: own }
  }
  const sessionId = receiver.agentSessionId
  if (sessionId) {
    for (const entry of probe.agentSessions()) {
      if (entry.sessionId !== sessionId || entry.paneKey === receiver.paneKey) {
        continue
      }
      const moved = probe.liveTerminal({ paneKey: entry.paneKey })
      if (moved) {
        return { state: 'live', terminal: moved }
      }
    }
  }
  const asleep = sleepingRecords(probe).find(
    (record) =>
      record.paneKey === receiver.paneKey ||
      (sessionId !== null && record.providerSession.id === sessionId)
  )
  if (asleep) {
    return { state: 'sleeping', worktreeId: asleep.worktreeId }
  }
  return { state: 'absent', closed: !paneIsSaved(probe, receiver.paneKey) }
}
