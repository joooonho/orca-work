import { ipcMain } from 'electron'
import type { AgentPermissionPromptInputRequest } from '../../shared/agent-permission-answered-intent'
import { agentHookServer } from '../agent-hooks/server'

/** Keys typed into a pane waiting on a real Claude permission prompt; main owns the menu model. */
export function registerAgentPermissionPromptInputHandler(): void {
  ipcMain.removeHandler('agentStatus:observePermissionPromptInput')
  ipcMain.handle(
    'agentStatus:observePermissionPromptInput',
    (_event, request: unknown): boolean => {
      if (typeof request !== 'object' || request === null) {
        return false
      }
      return agentHookServer.observePermissionPromptInput(
        request as AgentPermissionPromptInputRequest
      )
    }
  )
}
