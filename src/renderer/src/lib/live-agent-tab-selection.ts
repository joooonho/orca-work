import type { AppState } from '@/store'
import type { TerminalTab } from '../../../shared/types'
import { isTerminalTabGone } from './gone-terminal-ptys'
import { tabHasLivePty } from './tab-has-live-pty'

type LiveAgentSelectionState = Pick<
  AppState,
  | 'tabsByWorktree'
  | 'unifiedTabsByWorktree'
  | 'groupsByWorktree'
  | 'terminalLayoutsByTabId'
  | 'ptyIdsByTabId'
  | 'goneTerminalPtyIds'
  | 'agentStatusByPaneKey'
  | 'pendingStartupByTabId'
>

function isLiveTerminalTab(state: LiveAgentSelectionState, tab: TerminalTab): boolean {
  return tabHasLivePty(state.ptyIdsByTabId, tab.id) && !isTerminalTabGone(state, tab)
}

function latestAgentUpdateByTabId(state: LiveAgentSelectionState): Map<string, number> {
  const latest = new Map<string, number>()
  for (const entry of Object.values(state.agentStatusByPaneKey)) {
    const tabId = entry.tabId ?? entry.paneKey.slice(0, entry.paneKey.indexOf(':'))
    latest.set(tabId, Math.max(latest.get(tabId) ?? 0, entry.updatedAt))
  }
  return latest
}

/** 0 for the tab viewed last in its group, Infinity for one never viewed. */
function viewsAgo(state: LiveAgentSelectionState, worktreeId: string, tabId: string): number {
  const unifiedIds = new Set(
    (state.unifiedTabsByWorktree[worktreeId] ?? [])
      .filter((tab) => tab.contentType === 'terminal' && tab.entityId === tabId)
      .map((tab) => tab.id)
  )
  return Math.min(
    Infinity,
    ...(state.groupsByWorktree[worktreeId] ?? []).flatMap(({ recentTabIds = [] }) => {
      const index = recentTabIds.findLastIndex((id) => unifiedIds.has(id))
      return index === -1 ? [] : [recentTabIds.length - 1 - index]
    })
  )
}

export type WorkspaceFrontTab =
  /** Something the user can keep using: an editor, a browser, or a running or starting terminal. */
  | { kind: 'usable'; liveTerminalTabId: string | null }
  /** A terminal whose process is gone, or no tab at all. */
  | { kind: 'dead' }

export function describeWorkspaceFrontTab(
  state: LiveAgentSelectionState,
  worktreeId: string,
  activeRenderableTabId: string | null
): WorkspaceFrontTab {
  const front = (state.unifiedTabsByWorktree[worktreeId] ?? []).find(
    (tab) => tab.id === activeRenderableTabId
  )
  if (!front) {
    return { kind: 'dead' }
  }
  if (front.contentType !== 'terminal') {
    return { kind: 'usable', liveTerminalTabId: null }
  }
  const tab = (state.tabsByWorktree[worktreeId] ?? []).find(({ id }) => id === front.entityId)
  if (tab && isLiveTerminalTab(state, tab)) {
    return { kind: 'usable', liveTerminalTabId: tab.id }
  }
  // Why: a tab queued to launch has no PTY yet, but it is about to show what the user asked for.
  return tab && state.pendingStartupByTabId[tab.id]
    ? { kind: 'usable', liveTerminalTabId: null }
    : { kind: 'dead' }
}

/**
 * The running agent to show when the workspace's front tab is dead.
 * Why viewed-last first: it is the closest thing left to "the screen I was on".
 * Agents never opened have no such history, so the one that reported most recently wins.
 */
export function selectLiveAgentTabId(
  state: LiveAgentSelectionState,
  worktreeId: string
): string | null {
  const latestUpdate = latestAgentUpdateByTabId(state)
  const candidates = (state.tabsByWorktree[worktreeId] ?? [])
    .filter((tab) => isLiveTerminalTab(state, tab) && (latestUpdate.has(tab.id) || tab.launchAgent))
    .map((tab) => ({
      id: tab.id,
      viewsAgo: viewsAgo(state, worktreeId, tab.id),
      updatedAt: latestUpdate.get(tab.id) ?? tab.createdAt
    }))
  return (
    candidates.reduce<(typeof candidates)[number] | null>((best, candidate) => {
      if (!best || candidate.viewsAgo < best.viewsAgo) {
        return candidate
      }
      return candidate.viewsAgo === best.viewsAgo && candidate.updatedAt > best.updatedAt
        ? candidate
        : best
    }, null)?.id ?? null
  )
}

/** Handle of the latest local agent that reports from this workspace but has no tab in the window. */
export function findTablessAgentHandle(
  state: Pick<AppState, 'tabsByWorktree' | 'agentStatusByPaneKey'>,
  worktreeId: string,
  paneKey?: string
): string | null {
  const knownTabIds = new Set(
    Object.values(state.tabsByWorktree).flatMap((tabs) => tabs.map((tab) => tab.id))
  )
  const tabless = Object.values(state.agentStatusByPaneKey)
    .filter(
      (entry) =>
        entry.worktreeId === worktreeId &&
        !entry.connectionId &&
        Boolean(entry.terminalHandle) &&
        (!paneKey || entry.paneKey === paneKey) &&
        !knownTabIds.has(entry.tabId ?? entry.paneKey.slice(0, entry.paneKey.indexOf(':')))
    )
    .sort((a, b) => b.updatedAt - a.updatedAt)
  return tabless[0]?.terminalHandle ?? null
}
