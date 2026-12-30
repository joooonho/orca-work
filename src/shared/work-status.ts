/**
 * A Work's own status. Deliberately separate from `Worktree.workspaceStatus`:
 * the workspace lanes are user-editable and model a branch/PR flow, which does
 * not map onto a Work (a Work groups several projects plus a document folder).
 */
export type WorkStatus = 'pending' | 'in-progress' | 'on-hold' | 'completed'

export type WorkStatusDefinition = {
  id: WorkStatus
  /** English source string; the UI runs it through `translate()`. */
  label: string
  /** Lucide icon name resolved by the renderer. */
  icon: string
}

/** Fixed by design (D3): no lane editor, so the CLI and the PM agent can rely on these ids. */
export const WORK_STATUSES = [
  { id: 'pending', label: 'Pending', icon: 'circle' },
  { id: 'in-progress', label: 'In progress', icon: 'circle-dot' },
  { id: 'on-hold', label: 'On hold', icon: 'circle-pause' },
  { id: 'completed', label: 'Completed', icon: 'circle-check' }
] as const satisfies readonly WorkStatusDefinition[]

export const WORK_STATUS_IDS = [
  'pending',
  'in-progress',
  'on-hold',
  'completed'
] as const satisfies readonly WorkStatus[]

/** Why: existing Works have no stored status, so reading one must not look abandoned. */
export const DEFAULT_WORK_STATUS: WorkStatus = 'in-progress'

export function isWorkStatus(value: unknown): value is WorkStatus {
  return typeof value === 'string' && WORK_STATUS_IDS.some((id) => id === value)
}

/** Read-time fallback (D5), so adding the field needs no data migration. */
export function getWorkStatus(group: { status?: string }): WorkStatus {
  return isWorkStatus(group.status) ? group.status : DEFAULT_WORK_STATUS
}

export function getWorkStatusDefinition(status: WorkStatus): WorkStatusDefinition {
  return WORK_STATUSES.find((entry) => entry.id === status) ?? WORK_STATUSES[1]
}

/** Normalizes persisted/CLI input; blank clears the field back to the fallback. */
export function normalizeWorkStatus(value: unknown): WorkStatus | undefined {
  return isWorkStatus(value) ? value : undefined
}
