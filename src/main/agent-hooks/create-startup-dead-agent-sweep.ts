import { getRepoExecutionHostId, LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host'
import { getRepoIdFromWorktreeId } from '../../shared/worktree-id'
import { parseWorkspaceKey } from '../../shared/workspace-scope'
import { listDaemonLivePtyIds } from '../daemon/daemon-init'
import type { Store } from '../persistence'
import { agentHookServer } from './server'
import { StartupDeadAgentSweep } from './startup-dead-agent-sweep'

type SweepStore = Pick<
  Store,
  | 'getFolderWorkspace'
  | 'getProjectGroups'
  | 'getRepo'
  | 'getWorkspaceSession'
  | 'listWorkspaceSessions'
>

/** Whether the workspace's terminals run on an SSH host or a paired runtime instead of the local daemon. */
export function isRemoteWorkspace(store: SweepStore, workspaceId: string): boolean {
  const scope = parseWorkspaceKey(workspaceId)
  if (scope?.type === 'folder') {
    const workspace = store.getFolderWorkspace(scope.folderWorkspaceId)
    const group = store.getProjectGroups().find((entry) => entry.id === workspace?.projectGroupId)
    return Boolean(workspace?.connectionId || group?.connectionId)
  }
  const repo = store.getRepo(getRepoIdFromWorktreeId(scope?.worktreeId ?? workspaceId))
  return repo !== undefined && getRepoExecutionHostId(repo) !== LOCAL_EXECUTION_HOST_ID
}

export function createStartupDeadAgentSweep(
  store: SweepStore,
  /** Claude panes whose agent died while the app was closed; their open dispatches are lost (59 PR-2). */
  onDeadClaudeAgents?: (paneKeys: string[]) => void
): StartupDeadAgentSweep {
  return new StartupDeadAgentSweep({
    listLivePtyIds: listDaemonLivePtyIds,
    hydratedStatuses: () => agentHookServer.getHydratedStatuses(),
    localSession: () => store.getWorkspaceSession(),
    remoteSessions: () => {
      const localSession = store.getWorkspaceSession()
      return store.listWorkspaceSessions().filter((session) => session !== localSession)
    },
    isRemoteWorktree: (workspaceId) => isRemoteWorkspace(store, workspaceId),
    dropDeadAgentStatuses: (paneKeys) => {
      // Why: read the agent type before the drop clears the hydrated status.
      const claudePaneKeys = paneKeys.filter(
        (paneKey) => agentHookServer.getHydratedAgentType(paneKey) === 'claude'
      )
      agentHookServer.dropDeadAgentStatuses(paneKeys)
      if (claudePaneKeys.length > 0) {
        onDeadClaudeAgents?.(claudePaneKeys)
      }
    }
  })
}
