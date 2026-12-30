import { useAppStore } from '@/store'
import { callRuntimeRpc } from '@/runtime/runtime-rpc-client'
import { getRuntimeEnvironmentIdForWorktree } from './worktree-runtime-owner'
import {
  describeWorkspaceFrontTab,
  findTablessAgentHandle,
  selectLiveAgentTabId
} from './live-agent-tab-selection'

const TABLESS_AGENT_REVEAL_TIMEOUT_MS = 1_500

/** Gives a running agent that has no tab one, and focuses it. False when nothing was revealed. */
export async function revealTablessAgent(worktreeId: string, paneKey?: string): Promise<boolean> {
  const state = useAppStore.getState()
  // Why: a paired runtime owns its own tabs and mirrors them here; only local PTYs can be adopted.
  if (getRuntimeEnvironmentIdForWorktree(state, worktreeId)) {
    return false
  }
  const terminal = findTablessAgentHandle(state, worktreeId, paneKey)
  if (!terminal) {
    return false
  }
  try {
    await callRuntimeRpc(
      { kind: 'local' },
      'terminal.focus',
      { terminal, navigation: 'host' },
      { timeoutMs: TABLESS_AGENT_REVEAL_TIMEOUT_MS }
    )
    return true
  } catch (error) {
    // Why: the agent may have exited since it last reported; opening the workspace must still work.
    console.warn('[live-agent-first] could not reveal an agent without a tab', error)
    return false
  }
}

/**
 * Runs a sidebar activation so that a running agent, not a dead terminal, ends up in front.
 * A front tab the user can still use is left alone.
 */
export async function activateShowingLiveAgentFirst(
  worktreeId: string,
  activate: () => void
): Promise<void> {
  const before = useAppStore.getState()
  if (before.activeWorktreeId === worktreeId && before.activeView === 'terminal') {
    activate()
    return
  }
  const { activeRenderableTabId } = before.reconcileWorktreeTabModel(worktreeId)
  const state = useAppStore.getState()
  const front = describeWorkspaceFrontTab(state, worktreeId, activeRenderableTabId)
  let tabIdToShow = front.kind === 'usable' ? front.liveTerminalTabId : null
  if (front.kind === 'dead') {
    tabIdToShow = selectLiveAgentTabId(state, worktreeId)
    if (tabIdToShow) {
      // Why before activating: the first render mounts whatever is in front, and mounting a dead tab spawns a shell.
      state.setActiveTab(tabIdToShow)
    } else if (findTablessAgentHandle(state, worktreeId)) {
      await revealTablessAgent(worktreeId)
    }
  }
  activate()
  // Why: activation may open slept sessions in new tabs, which would otherwise cover the running one.
  if (tabIdToShow && useAppStore.getState().activeTabId !== tabIdToShow) {
    useAppStore.getState().setActiveTab(tabIdToShow)
  }
}
