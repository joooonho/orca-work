import type { AppState } from '@/store'
import {
  agentProviderSessionsEqual,
  type PaneAgentConversation
} from '../../../shared/agent-session-resume'
import { parsePaneKey } from '../../../shared/stable-pane-id'
import type { TerminalPaneLayoutNode, TerminalTab } from '../../../shared/types'

function sameConversation(
  a: Pick<PaneAgentConversation, 'agent' | 'providerSession'>,
  b: Pick<PaneAgentConversation, 'agent' | 'providerSession'>
): boolean {
  return (
    a.agent === b.agent && agentProviderSessionsEqual(a.agent, a.providerSession, b.providerSession)
  )
}

function layoutHasLeaf(node: TerminalPaneLayoutNode | null | undefined, leafId: string): boolean {
  return Boolean(
    node &&
    (node.type === 'leaf'
      ? node.leafId === leafId
      : layoutHasLeaf(node.first, leafId) || layoutHasLeaf(node.second, leafId))
  )
}

/**
 * Notes on the tab which conversation runs in a pane; null forgets it.
 * Why on the tab: it is saved, renamed, and deleted with the tab, so no record can outlive a closed one.
 * Returns the same map when nothing changed, since a new one rewrites the saved session.
 */
export function withPaneAgentConversation(
  state: Pick<AppState, 'tabsByWorktree' | 'terminalLayoutsByTabId'>,
  paneKey: string,
  conversation: PaneAgentConversation | null
): AppState['tabsByWorktree'] {
  const pane = parsePaneKey(paneKey)
  const owner =
    pane &&
    Object.entries(state.tabsByWorktree).find(([, tabs]) =>
      tabs.some((tab) => tab.id === pane.tabId)
    )
  if (!pane || !owner) {
    return state.tabsByWorktree
  }
  const [worktreeId, tabs] = owner
  const tab = tabs.find(({ id }) => id === pane.tabId) as TerminalTab
  const current = tab.agentConversationByLeafId?.[pane.leafId]
  const next =
    conversation && current && !conversation.launchConfig && sameConversation(current, conversation)
      ? // Why: a finished turn no longer knows its launch options, but the session still runs with them.
        { ...conversation, ...(current.launchConfig ? { launchConfig: current.launchConfig } : {}) }
      : conversation
  if (JSON.stringify(next ?? null) === JSON.stringify(current ?? null)) {
    return state.tabsByWorktree
  }
  const root = state.terminalLayoutsByTabId[tab.id]?.root
  const byLeafId = Object.fromEntries(
    Object.entries(tab.agentConversationByLeafId ?? {}).filter(
      ([leafId]) => leafId !== pane.leafId && (!root || layoutHasLeaf(root, leafId))
    )
  )
  if (next) {
    byLeafId[pane.leafId] = next
  }
  const { agentConversationByLeafId: _previous, ...rest } = tab
  void _previous
  const nextTab: TerminalTab =
    Object.keys(byLeafId).length > 0 ? { ...rest, agentConversationByLeafId: byLeafId } : rest
  return {
    ...state.tabsByWorktree,
    [worktreeId]: tabs.map((candidate) => (candidate === tab ? nextTab : candidate))
  }
}

type ReopenState = Pick<
  AppState,
  | 'tabsByWorktree'
  | 'terminalLayoutsByTabId'
  | 'goneTerminalPtyIds'
  | 'ptyIdsByTabId'
  | 'agentStatusByPaneKey'
  | 'sleepingAgentSessionsByPaneKey'
  | 'pendingStartupByTabId'
  | 'automaticAgentResumeClaimsByTabId'
>

function savedPanePtyId(state: ReopenState, tab: TerminalTab, leafId: string): string | null {
  return state.terminalLayoutsByTabId[tab.id]?.ptyIdsByLeafId?.[leafId] ?? tab.ptyId
}

function isOpenElsewhere(
  state: ReopenState,
  conversation: PaneAgentConversation,
  paneKey: string
): boolean {
  const ownTabId = parsePaneKey(paneKey)?.tabId
  const isGone = (ptyId: string | null): boolean =>
    !ptyId || Boolean(state.goneTerminalPtyIds[ptyId])
  const tabs = Object.values(state.tabsByWorktree).flat()
  const matches = (
    agent: string | undefined,
    providerSession: PaneAgentConversation['providerSession'] | undefined
  ): boolean =>
    agent === conversation.agent &&
    providerSession !== undefined &&
    agentProviderSessionsEqual(agent, providerSession, conversation.providerSession)

  const runsInAnotherPane = tabs.some((tab) =>
    Object.entries(tab.agentConversationByLeafId ?? {}).some(
      ([leafId, other]) =>
        `${tab.id}:${leafId}` !== paneKey &&
        sameConversation(other, conversation) &&
        (state.ptyIdsByTabId[tab.id]?.length ?? 0) > 0 &&
        !isGone(savedPanePtyId(state, tab, leafId))
    )
  )
  const reportsFromAnotherPane = Object.values(state.agentStatusByPaneKey).some((entry) => {
    if (entry.paneKey === paneKey || !matches(entry.agentType, entry.providerSession)) {
      return false
    }
    const pane = parsePaneKey(entry.paneKey)
    const tab = pane && tabs.find(({ id }) => id === pane.tabId)
    // Why true without a tab: an agent the window does not show yet is still running that conversation.
    return !pane || !tab || !isGone(savedPanePtyId(state, tab, pane.leafId))
  })
  return (
    runsInAnotherPane ||
    reportsFromAnotherPane ||
    // Why: that pane's own wake will reopen it.
    Object.values(state.sleepingAgentSessionsByPaneKey).some(
      (record) => record.paneKey !== paneKey && matches(record.agent, record.providerSession)
    ) ||
    Object.entries(state.pendingStartupByTabId).some(
      ([tabId, startup]) =>
        tabId !== ownTabId && matches(startup.launchAgent, startup.resumeProviderSession)
    ) ||
    Object.entries(state.automaticAgentResumeClaimsByTabId).some(
      ([tabId, claim]) => tabId !== ownTabId && matches(claim.launchAgent, claim.providerSession)
    )
  )
}

/**
 * The conversation to reopen in a pane the user is opening, when its process died with the app or the daemon.
 * Null whenever that is not certain; the pane then starts a plain shell, as it always did.
 */
export function findConversationToReopen(
  state: ReopenState,
  worktreeId: string,
  paneKey: string
): PaneAgentConversation | null {
  const pane = parsePaneKey(paneKey)
  const tab = pane && state.tabsByWorktree[worktreeId]?.find(({ id }) => id === pane.tabId)
  const conversation = tab?.agentConversationByLeafId?.[pane?.leafId ?? '']
  if (!pane || !tab || !conversation) {
    return null
  }
  const ptyId = savedPanePtyId(state, tab, pane.leafId)
  if (!ptyId || !state.goneTerminalPtyIds[ptyId]) {
    return null
  }
  return isOpenElsewhere(state, conversation, paneKey) ? null : conversation
}
