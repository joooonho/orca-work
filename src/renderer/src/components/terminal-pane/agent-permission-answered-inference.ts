import {
  AGENT_STATUS_STALE_AFTER_MS,
  type AgentStatusEntry
} from '../../../../shared/agent-status-types'
import {
  isClaudePermissionWait,
  type AgentPermissionPromptInputRequest
} from '../../../../shared/agent-permission-answered-intent'
import { isExplicitAgentStatusFresh } from '@/lib/agent-status'

export type AgentPermissionAnsweredInference = {
  observeSentTerminalInput(data: string): void
}

type AgentPermissionAnsweredInferenceDeps = {
  paneKey: string
  getStatusEntry: () => AgentStatusEntry | undefined
  observePermissionPromptInput: (
    request: AgentPermissionPromptInputRequest
  ) => boolean | Promise<boolean> | void
  now?: () => number
}

/** Forwards input typed into a pane that waits on a real Claude permission
 *  prompt. The menu model (arrows, Tab feedback editor, row-1 Yes, Esc) lives
 *  in main so `orca terminal send` answers share the same cursor; the renderer
 *  only gates on its fresh status so ordinary typing never crosses IPC. */
export function createAgentPermissionAnsweredInference({
  paneKey,
  getStatusEntry,
  observePermissionPromptInput,
  now = () => Date.now()
}: AgentPermissionAnsweredInferenceDeps): AgentPermissionAnsweredInference {
  return {
    observeSentTerminalInput(data) {
      if (data.length === 0) {
        return
      }
      const entry = getStatusEntry()
      if (
        !entry ||
        !isClaudePermissionWait(entry.agentType, entry.state, entry.toolName) ||
        !isExplicitAgentStatusFresh(entry, now(), AGENT_STATUS_STALE_AFTER_MS)
      ) {
        return
      }
      void observePermissionPromptInput({
        paneKey,
        data,
        baselineStateStartedAt: entry.stateStartedAt
      })
    }
  }
}
