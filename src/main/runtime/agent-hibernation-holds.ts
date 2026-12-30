import type { OrchestrationDb } from './orchestration/db'
import type { RuntimeAgentHibernationHoldReason } from '../../shared/runtime-types'
import { parsePaneKey } from '../../shared/stable-pane-id'

export type AgentHibernationHoldDb = Pick<
  OrchestrationDb,
  'listTasks' | 'getDispatchContext' | 'getActiveCoordinatorRun' | 'getUndeliveredUnreadMessages'
>

export type AgentHibernationHoldTerminal = {
  handle: string | null
  paneKey: string | null
}

/** What the orchestration DB says is still in flight, gathered once per sweep. */
export type AgentHibernationOrchestrationSnapshot = {
  workerHandles: Set<string>
  workerPaneKeys: string[]
  coordinatorHandles: Set<string>
}

// Why: a hibernated worker's dispatch fails as "agent exited" and its answers never arrive.
const IN_FLIGHT_TASK_STATUSES = ['dispatched', 'blocked'] as const

function samePane(a: string, b: string): boolean {
  if (a === b) {
    return true
  }
  // Why: the leaf UUID survives a tab break-out that remints the tab half (mirrors the DB's own match).
  const aLeaf = parsePaneKey(a)?.leafId
  const bLeaf = parsePaneKey(b)?.leafId
  return Boolean(aLeaf && bLeaf && aLeaf === bLeaf)
}

export function snapshotOrchestrationForHibernation(
  db: AgentHibernationHoldDb
): AgentHibernationOrchestrationSnapshot {
  const snapshot: AgentHibernationOrchestrationSnapshot = {
    workerHandles: new Set(),
    workerPaneKeys: [],
    coordinatorHandles: new Set()
  }
  const run = db.getActiveCoordinatorRun()
  if (run?.coordinator_handle) {
    snapshot.coordinatorHandles.add(run.coordinator_handle)
  }
  for (const status of IN_FLIGHT_TASK_STATUSES) {
    for (const task of db.listTasks({ status })) {
      const dispatch = db.getDispatchContext(task.id)
      if (!dispatch || (dispatch.status !== 'pending' && dispatch.status !== 'dispatched')) {
        continue
      }
      if (dispatch.assignee_handle) {
        snapshot.workerHandles.add(dispatch.assignee_handle)
      }
      if (dispatch.assignee_pane_key) {
        snapshot.workerPaneKeys.push(dispatch.assignee_pane_key)
      }
      // Why: a PM that handed out work waits for its workers' reports, like a run coordinator.
      if (task.created_by_terminal_handle) {
        snapshot.coordinatorHandles.add(task.created_by_terminal_handle)
      }
    }
  }
  return snapshot
}

/** Why a terminal must stay awake for orchestration; empty when it may hibernate. */
export function getAgentHibernationHoldReasons(
  db: AgentHibernationHoldDb,
  snapshot: AgentHibernationOrchestrationSnapshot,
  terminal: AgentHibernationHoldTerminal
): RuntimeAgentHibernationHoldReason[] {
  const reasons: RuntimeAgentHibernationHoldReason[] = []
  const { handle, paneKey } = terminal
  // Why: handles re-mint on renderer reloads, so the dispatch's pane key is the sturdier match.
  if (
    (handle && snapshot.workerHandles.has(handle)) ||
    (paneKey && snapshot.workerPaneKeys.some((key) => samePane(key, paneKey)))
  ) {
    reasons.push('task')
  }
  if (handle && snapshot.coordinatorHandles.has(handle)) {
    reasons.push('coordinator')
  }
  if (handle && db.getUndeliveredUnreadMessages(handle).length > 0) {
    reasons.push('message')
  }
  return reasons
}
