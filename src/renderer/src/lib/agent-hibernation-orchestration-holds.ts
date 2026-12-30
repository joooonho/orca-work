import type { AppState } from '@/store/types'
import { callRuntimeRpc, type RuntimeClientTarget } from '@/runtime/runtime-rpc-client'
import { getRuntimeEnvironmentIdForWorktree } from './worktree-runtime-owner'
import type { RuntimeAgentHibernationHoldsResult } from '../../../shared/runtime-types'

/**
 * PTYs the orchestration runtime still needs awake: an unfinished task, a
 * coordinator awaiting reports, or an undelivered message (35). Asks the local
 * runtime and every remote runtime that owns a terminal worktree.
 * Returns null when any owner could not answer, so the caller fails closed.
 */
export async function collectOrchestrationHeldPtyIds(state: AppState): Promise<string[] | null> {
  const targets: RuntimeClientTarget[] = [{ kind: 'local' }]
  const environmentIds = new Set<string>()
  for (const worktreeId of Object.keys(state.tabsByWorktree)) {
    const environmentId = getRuntimeEnvironmentIdForWorktree(state, worktreeId)
    if (environmentId && !environmentIds.has(environmentId)) {
      environmentIds.add(environmentId)
      targets.push({ kind: 'environment', environmentId })
    }
  }
  try {
    const results = await Promise.all(
      targets.map((target) =>
        callRuntimeRpc<RuntimeAgentHibernationHoldsResult>(
          target,
          'agentHibernation.holds',
          undefined,
          { timeoutMs: 10_000 }
        )
      )
    )
    return results.flatMap((result) => result.holds.map((hold) => hold.ptyId))
  } catch {
    // Why: without the runtime's word a dispatched worker could be killed mid-task.
    return null
  }
}
