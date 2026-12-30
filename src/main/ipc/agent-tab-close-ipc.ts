import { ipcMain } from 'electron'
import { clearMigrationUnsupportedPtysByTabPrefix } from '../agent-hooks/migration-unsupported-pty-state'
import { agentHookServer } from '../agent-hooks/server'
import { isValidAgentStatusDropTabId } from './agent-status-ipc-boundary'

/** The renderer sends `agentStatus:dropByTabPrefix` exactly when a terminal tab closes. */
export function registerAgentTabCloseIpcHandler(onTabClosed: (tabId: string) => void): void {
  ipcMain.removeAllListeners('agentStatus:dropByTabPrefix')
  ipcMain.on('agentStatus:dropByTabPrefix', (_event, tabId: unknown) => {
    if (!isValidAgentStatusDropTabId(tabId)) {
      return
    }
    try {
      agentHookServer.dropStatusEntriesByTabPrefix(tabId)
      clearMigrationUnsupportedPtysByTabPrefix(tabId)
    } catch (err) {
      console.warn('[agent-hooks] dropStatusEntriesByTabPrefix failed:', err)
    }
    try {
      // Why (54): a sleeping tab has no PTY whose exit would remove it from the saved session.
      onTabClosed(tabId)
    } catch (err) {
      console.warn('[agent-hooks] failed to forget a closed sleeping tab:', err)
    }
  })
}
