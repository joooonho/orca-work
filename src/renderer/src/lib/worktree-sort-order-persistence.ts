import { callRuntimeRpc } from '@/runtime/runtime-rpc-client'
import { parseExecutionHostId } from '../../../shared/execution-host'
import type { WorktreeRuntimeOwnerState } from './worktree-runtime-owner'
import { splitWorktreeSortOrderByHost } from './worktree-sort-order-host-split'

const lastPersistedOrderByHost = new Map<string, readonly string[]>()

export function resetPersistedWorktreeSortOrdersForTests(): void {
  lastPersistedOrderByHost.clear()
}

function isSameOrder(a: readonly string[] | undefined, b: readonly string[]): boolean {
  return a !== undefined && a.length === b.length && a.every((id, index) => id === b[index])
}

function trackSortOrderPersistence(
  hostId: string,
  orderedIds: readonly string[],
  promise: Promise<unknown>
): void {
  lastPersistedOrderByHost.set(hostId, orderedIds)
  void promise.catch(() => {
    // Why: sort-order restore is best-effort; SSH disconnects during smart sort
    // must not surface as unhandled rejections that pollute crash diagnostics.
    // A newer order may already be recorded, so only forget this attempt's own.
    if (lastPersistedOrderByHost.get(hostId) === orderedIds) {
      lastPersistedOrderByHost.delete(hostId)
    }
  })
}

export function persistWorktreeSortOrderByHost(
  state: WorktreeRuntimeOwnerState,
  orderedIds: readonly string[]
): void {
  for (const group of splitWorktreeSortOrderByHost(state, orderedIds)) {
    // Why: a remote save echoes back as reposChanged, which rebuilds the list and re-enters here.
    if (isSameOrder(lastPersistedOrderByHost.get(group.hostId), group.orderedIds)) {
      continue
    }
    const parsed = parseExecutionHostId(group.hostId)
    if (parsed?.kind === 'runtime') {
      trackSortOrderPersistence(
        group.hostId,
        group.orderedIds,
        callRuntimeRpc(
          { kind: 'environment', environmentId: parsed.environmentId },
          'worktree.persistSortOrder',
          { orderedIds: group.orderedIds },
          { timeoutMs: 15_000 }
        )
      )
      continue
    }

    trackSortOrderPersistence(
      group.hostId,
      group.orderedIds,
      window.api.worktrees.persistSortOrder({ orderedIds: group.orderedIds })
    )
  }
}
