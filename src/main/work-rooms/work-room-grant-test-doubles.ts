import type { SleepingAgentSessionRecord } from '../../shared/agent-session-resume'
import type { ProjectGroup, TerminalTab, WorkspaceSessionState } from '../../shared/types'
import type { WorkRoomGrant } from '../../shared/work-room-grants'
import type { GrantReceiverProbe, LiveGrantTerminal } from './work-room-grant-receivers'
import { WorkRoomGrantService } from './work-room-grant-service'

// Test-only: terminals, agent sessions and saved panes the grant service sees, set by hand.

/** A pane key the real parser accepts: `tab<n>:<uuid>`. */
export function paneKeyOf(n: number): string {
  return `tab${n}:00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
}

export type FakeGrantProbe = GrantReceiverProbe & {
  /** A running terminal; also saved in the layout, as an open tab is. */
  start(
    paneKey: string,
    handle: string,
    options?: { sessionId?: string; worktreeId?: string }
  ): void
  /** The PTY is gone; the pane stays saved unless `close` runs too. */
  stop(paneKey: string): void
  close(paneKey: string): void
  /** Hibernate: stop the terminal and leave a sleeping record for its session. */
  sleep(paneKey: string, sessionId: string, worktreeId?: string): void
}

export function createFakeGrantProbe(): FakeGrantProbe {
  const live = new Map<string, LiveGrantTerminal>()
  const sessions = new Map<string, string>()
  const session: Pick<
    WorkspaceSessionState,
    'tabsByWorktree' | 'terminalLayoutsByTabId' | 'sleepingAgentSessionsByPaneKey'
  > = { tabsByWorktree: {}, terminalLayoutsByTabId: {}, sleepingAgentSessionsByPaneKey: {} }
  const tabIdOf = (paneKey: string) => paneKey.slice(0, paneKey.indexOf(':'))
  return {
    liveTerminal: (ref) => {
      if (ref.paneKey) {
        return live.get(ref.paneKey) ?? null
      }
      return [...live.values()].find((terminal) => terminal.handle === ref.handle) ?? null
    },
    agentSessions: () =>
      [...sessions.entries()].map(([paneKey, sessionId]) => ({ paneKey, sessionId })),
    workspaceSessions: () => [session],
    start(paneKey, handle, options = {}) {
      const worktreeId = options.worktreeId ?? 'folder:f1'
      live.set(paneKey, { paneKey, handle, worktreeId })
      if (options.sessionId) {
        sessions.set(paneKey, options.sessionId)
      }
      const tabs = session.tabsByWorktree[worktreeId] ?? []
      if (!tabs.some((tab) => tab.id === tabIdOf(paneKey))) {
        session.tabsByWorktree[worktreeId] = [
          ...tabs,
          { id: tabIdOf(paneKey), worktreeId } as unknown as TerminalTab
        ]
      }
    },
    stop(paneKey) {
      live.delete(paneKey)
    },
    close(paneKey) {
      live.delete(paneKey)
      sessions.delete(paneKey)
      for (const [worktreeId, tabs] of Object.entries(session.tabsByWorktree)) {
        session.tabsByWorktree[worktreeId] = tabs.filter((tab) => tab.id !== tabIdOf(paneKey))
      }
    },
    sleep(paneKey, sessionId, worktreeId = 'folder:f1') {
      live.delete(paneKey)
      sessions.delete(paneKey)
      session.sleepingAgentSessionsByPaneKey = {
        ...session.sleepingAgentSessionsByPaneKey,
        [paneKey]: {
          paneKey,
          worktreeId,
          agent: 'claude',
          providerSession: { key: 'session_id', id: sessionId },
          prompt: '',
          state: 'done',
          capturedAt: 1,
          updatedAt: 1,
          origin: 'live'
        } as SleepingAgentSessionRecord
      }
    }
  }
}

export function createGrantHarness(
  groups: ProjectGroup[],
  options: { now?: () => number; closedGraceMs?: number } = {}
) {
  let grants: WorkRoomGrant[] = []
  let nextId = 0
  const probe = createFakeGrantProbe()
  const store = {
    getProjectGroups: () => groups,
    getIntakeSettings: () => ({ connectorId: 'portal-connector' }),
    getWorkRoomGrants: () => [...grants],
    setWorkRoomGrants: (next: readonly WorkRoomGrant[]) => {
      grants = [...next]
    }
  }
  const service = new WorkRoomGrantService({
    store,
    probe,
    now: options.now,
    createId: () => `grant-${++nextId}`,
    closedGraceMs: options.closedGraceMs
  })
  return { service, probe, store, grants: () => grants }
}
