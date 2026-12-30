import { resolveClaudeSessionLink } from '../../shared/claude-session-link'
import { createRealClaudeSessionLinkSource } from '../../shared/claude-session-link-source'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { startRealClaudeSessionsWatch } from './claude-sessions-watch'
import {
  createHookPaneAttributionResolver,
  type HookPaneAttributionResolver
} from './hook-pane-attribution'

type AttributionRuntime = Pick<
  OrcaRuntimeService,
  | 'listManagedWorktrees'
  | 'listFolderWorkspaces'
  | 'listTerminals'
  | 'isTerminalRunningAgent'
  | 'getTerminalPaneKey'
>

/**
 * Places local hook events by session link, else cwd, using the runtime's
 * workspaces and terminals. Starts the one watch on the Claude sessions folder;
 * call `close` when the app quits.
 */
export function createRuntimeHookPaneAttributionResolver(runtime: AttributionRuntime): {
  resolver: HookPaneAttributionResolver
  close: () => void
} {
  const sessionLinkSource = createRealClaudeSessionLinkSource()
  const sessionsWatch = startRealClaudeSessionsWatch(sessionLinkSource)
  const resolver = createHookPaneAttributionResolver({
    sessionLinkGeneration: sessionsWatch,
    resolveSessionLink: (sessionId) => resolveClaudeSessionLink(sessionLinkSource, { sessionId }),
    isKnownPaneKey: async (paneKey) => {
      const { terminals } = await runtime.listTerminals(undefined, 10_000)
      return terminals.some((terminal) => runtime.getTerminalPaneKey(terminal.handle) === paneKey)
    },
    listLocalWorkspaces: async () => {
      const worktrees = await runtime.listManagedWorktrees(undefined, 10_000)
      return [
        // Why: the HTTP hook endpoint is loopback-only, so its cwd is a local path; remote paths could collide.
        ...runtime
          .listFolderWorkspaces()
          .filter((folder) => !folder.connectionId)
          .map((folder) => ({ worktreeId: `folder:${folder.id}`, path: folder.folderPath })),
        ...worktrees.worktrees
          .filter((worktree) => !worktree.hostId || worktree.hostId === 'local')
          .map((worktree) => ({ worktreeId: worktree.id, path: worktree.path }))
      ]
    },
    listAgentPaneKeys: async (worktreeId) => {
      const { terminals } = await runtime.listTerminals(undefined, 10_000)
      const paneKeys = await Promise.all(
        terminals
          .filter((terminal) => terminal.worktreeId === worktreeId && terminal.sleeping !== true)
          .map(async (terminal) =>
            (await runtime.isTerminalRunningAgent(terminal.handle))
              ? runtime.getTerminalPaneKey(terminal.handle)
              : null
          )
      )
      return paneKeys.filter((paneKey): paneKey is string => Boolean(paneKey))
    }
  })
  return { resolver, close: () => sessionsWatch.close() }
}
