import type { OrchestrationDb } from '../../orchestration/db'
import { isDispatchAssignee, isSamePane } from '../../orchestration/lifecycle-reconciliation'
import { findDispatchCoordinator } from '../../orchestration/orca-reports'

export const TASK_NOTE_MAX_CHARS = 500

export type TaskNoteRuntime = {
  getOrchestrationDb: () => Pick<
    OrchestrationDb,
    'getTask' | 'getDispatchContext' | 'getDispatchContextById' | 'recordProgressNote'
  >
  getTerminalPaneKey: (handle: string) => string | null
}

/** `task-update --note`: only the open dispatch's worker or its coordinator may write it. */
export function recordTaskProgressNote(
  runtime: TaskNoteRuntime,
  args: { taskId: string; note: string; from?: string; senderPaneKey?: string }
): void {
  const db = runtime.getOrchestrationDb()
  if (!db.getTask(args.taskId)) {
    throw new Error(`Task not found: ${args.taskId}`)
  }
  const dispatch = db.getDispatchContext(args.taskId)
  if (dispatch?.status !== 'dispatched') {
    throw new Error(`Task ${args.taskId} has no open dispatch to note progress on`)
  }
  const handle = args.from ?? null
  const paneKey = args.senderPaneKey ?? (handle ? runtime.getTerminalPaneKey(handle) : null)
  const coordinator = findDispatchCoordinator(
    db,
    dispatch.id,
    dispatch.task_id,
    dispatch.assignee_handle
  )
  const coordinatorPaneKey = coordinator ? runtime.getTerminalPaneKey(coordinator) : null
  const isCoordinator =
    paneKey && coordinatorPaneKey
      ? isSamePane(coordinatorPaneKey, paneKey)
      : coordinator !== null && coordinator === handle
  if (!isCoordinator && !isDispatchAssignee(dispatch, { handle, paneKey })) {
    throw new Error(
      `Only the worker or the coordinator of dispatch ${dispatch.id} can note its progress; ` +
        `received handle ${handle ?? '<missing>'}`
    )
  }
  db.recordProgressNote(dispatch.id, args.note)
}
