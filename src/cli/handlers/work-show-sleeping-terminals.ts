import type { RuntimeTerminalListResult } from '../../shared/runtime-types'
import { folderWorkspaceKey } from '../../shared/workspace-scope'
import type { RuntimeClient } from '../runtime-client'

export type WorkShowSleepingTerminal = {
  handle: string
  worktreeId: string
  title: string | null
}

// Why: generous so a Work with many members still lists every sleeper.
const SLEEPING_TERMINAL_LIST_LIMIT = 2000

/**
 * Hibernated agent terminals in the Work's member worktrees and document
 * folders (35), so a PM does not mistake a sleeping worker for a dead one.
 * Never fails `work show`: an unavailable terminal graph just lists none.
 */
export async function listWorkSleepingTerminals(
  client: Pick<RuntimeClient, 'call'>,
  scope: { worktreeIds: readonly string[]; documentFolderIds: readonly string[] }
): Promise<WorkShowSleepingTerminal[]> {
  const ids = new Set([
    ...scope.worktreeIds,
    ...scope.documentFolderIds,
    ...scope.documentFolderIds.map((id) => folderWorkspaceKey(id))
  ])
  try {
    const listed = await client.call<RuntimeTerminalListResult>('terminal.list', {
      limit: SLEEPING_TERMINAL_LIST_LIMIT
    })
    return listed.result.terminals
      .filter((terminal) => terminal.sleeping === true && ids.has(terminal.worktreeId))
      .map(({ handle, worktreeId, title }) => ({ handle, worktreeId, title }))
  } catch {
    return []
  }
}

export function formatWorkSleepingTerminals(
  sleeping: readonly WorkShowSleepingTerminal[] | undefined
): string[] {
  if (!sleeping || sleeping.length === 0) {
    return []
  }
  return [
    'Sleeping agents (hibernated, not dead; `terminal send` / `orchestration dispatch --inject` to the same handle wakes them):',
    ...sleeping.map(
      (terminal) =>
        `  - ${terminal.handle}  ${terminal.title ?? '(untitled)'}  worktree id:${terminal.worktreeId}`
    )
  ]
}
