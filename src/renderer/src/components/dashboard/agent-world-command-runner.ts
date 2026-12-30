import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { callRuntimeRpc, getActiveRuntimeTarget } from '@/runtime/runtime-rpc-client'
import { getSettingsForWorktreeRuntimeOwner } from '@/lib/worktree-runtime-owner'
import { sendNotesToActiveAgentSession } from '@/lib/active-agent-note-send'
import { findActiveRuntimeTerminal } from '@/lib/active-agent-note-target'
import { launchAgentInNewTab } from '@/lib/launch-agent-in-new-tab'
import type { AgentWorldCommand } from '../../../../shared/agent-world-commands'

const COMMAND_RPC_TIMEOUT_MS = 5000
const DESKTOP_CLIENT = { id: 'orca-desktop', type: 'desktop' as const }

function fail(key: string, fallback: string): false {
  toast.error(translate(`agentWorld.command.${key}`, fallback))
  return false
}

/**
 * Runs an Agent World command in the main window with the actions Orca's own UI
 * uses: the notes "send to agent" path (guarded paste + Enter, waits for the
 * TUI), the runtime's terminal interrupt, and the tab bar's agent launch (so
 * the agent's default args, e.g. skip-permissions, are honoured).
 */
export async function runAgentWorldCommand(command: AgentWorldCommand): Promise<boolean> {
  switch (command.kind) {
    case 'send-instruction': {
      const { worktreeId, tabId, leafId } = command.target
      const result = await sendNotesToActiveAgentSession({
        worktreeId,
        prompt: command.text,
        noteTarget: { tabId, leafId }
      })
      if (result.status === 'sent') {
        return true
      }
      return result.status === 'permission'
        ? fail('needsPermission', 'The agent is waiting for a permission answer.')
        : fail('sendFailed', 'The agent did not accept the instruction.')
    }
    case 'interrupt': {
      const { worktreeId, tabId, leafId } = command.target
      const state = useAppStore.getState()
      const runtimeTarget = getActiveRuntimeTarget(
        getSettingsForWorktreeRuntimeOwner(state, worktreeId)
      )
      const terminal = await findActiveRuntimeTerminal(
        runtimeTarget,
        worktreeId,
        { tabId, leafId },
        COMMAND_RPC_TIMEOUT_MS
      ).catch(() => null)
      if (!terminal) {
        return fail('terminalGone', 'That agent terminal is no longer available.')
      }
      // Why: same as `orca terminal send --interrupt`: Ctrl+C to the agent's PTY.
      await callRuntimeRpc(
        runtimeTarget,
        'terminal.send',
        { terminal: terminal.handle, interrupt: true, client: DESKTOP_CLIENT },
        { timeoutMs: COMMAND_RPC_TIMEOUT_MS }
      )
      return true
    }
    case 'start-session': {
      const state = useAppStore.getState()
      if (!state.allWorktrees().some((worktree) => worktree.id === command.worktreeId)) {
        return fail('worktreeGone', 'That worktree is no longer open in Orca.')
      }
      if (state.settings?.disabledTuiAgents?.includes(command.agent)) {
        return fail('agentDisabled', 'Claude is disabled in Settings → Agents.')
      }
      const launched = launchAgentInNewTab({ agent: command.agent, worktreeId: command.worktreeId })
      return launched ? true : fail('launchFailed', 'Could not start a new agent session.')
    }
  }
}
