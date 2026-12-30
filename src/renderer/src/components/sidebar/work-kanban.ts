import type { WorkspaceStatusDefinition } from '../../../../shared/types'
import { WORK_STATUS_IDS, type WorkStatus } from '../../../../shared/work-status'
import type { WorkListEntry } from './work-list-entries'

/** Fixed lane order for the Work board (no lane editor: the CLI and PM agent rely on these ids). */
export const WORK_KANBAN_LANES: readonly WorkStatus[] = [
  'pending',
  'in-progress',
  'on-hold',
  'completed'
]

/**
 * Why: the Work board borrows the worktree board's lane visuals, so each Work status is
 * expressed as a workspace status definition (colour + icon ids from the shared options).
 */
const LANE_VISUALS: Record<WorkStatus, { color: string; icon: string }> = {
  pending: { color: 'neutral', icon: 'circle' },
  'in-progress': { color: 'conductor-progress', icon: 'conductor-progress' },
  'on-hold': { color: 'amber', icon: 'circle-pause' },
  completed: { color: 'conductor-done', icon: 'conductor-done' }
}

export function workLaneVisual(status: WorkStatus, label: string): WorkspaceStatusDefinition {
  return { id: status, label, ...LANE_VISUALS[status] }
}

/** Overdue first, then nearest due date, then undated; ties by most recently updated. */
export function compareWorkKanbanEntries(a: WorkListEntry, b: WorkListEntry): number {
  const aDue = a.group.dueDate
  const bDue = b.group.dueDate
  if (aDue && bDue && aDue !== bDue) {
    // ISO `YYYY-MM-DD` sorts lexically; the earliest (most overdue) date comes first.
    return aDue < bDue ? -1 : 1
  }
  if (aDue && !bDue) {
    return -1
  }
  if (!aDue && bDue) {
    return 1
  }
  return b.group.updatedAt - a.group.updatedAt
}

export function groupWorkKanbanEntries(
  entries: readonly WorkListEntry[]
): Map<WorkStatus, WorkListEntry[]> {
  const lanes = new Map<WorkStatus, WorkListEntry[]>(
    WORK_KANBAN_LANES.map((status) => [status, []])
  )
  for (const entry of entries) {
    lanes.get(entry.status)?.push(entry)
  }
  for (const list of lanes.values()) {
    list.sort(compareWorkKanbanEntries)
  }
  return lanes
}

export type WorkListView = 'board' | 'list'
export const WORK_LIST_VIEW_STORAGE_KEY = 'orca.workList.view'

export function readWorkListView(storage: Pick<Storage, 'getItem'> | null): WorkListView {
  try {
    return storage?.getItem(WORK_LIST_VIEW_STORAGE_KEY) === 'list' ? 'list' : 'board'
  } catch {
    return 'board'
  }
}

export function writeWorkListView(
  storage: Pick<Storage, 'setItem'> | null,
  view: WorkListView
): void {
  try {
    storage?.setItem(WORK_LIST_VIEW_STORAGE_KEY, view)
  } catch {
    // Storage may be unavailable (private mode / quota); the choice just isn't remembered.
  }
}

export const WORK_KANBAN_DRAG_TYPE = 'application/x-orca-work-id'

export function isWorkKanbanLane(value: string): value is WorkStatus {
  return WORK_STATUS_IDS.some((id) => id === value)
}
