import type { IntakeProvenance } from '../../shared/intake-types'
import type { IntakeWorkCreateInput } from '../../shared/intake-work-input'
import type { FolderWorkspace, ProjectGroup, ScheduleItem, WorktreeMeta } from '../../shared/types'
import type { WorkLinkedSource } from '../../shared/work-linked-sources'
import type { Store } from '../persistence'

/** What accept and revert may do to Works and items; the runtime methods behind it notify the renderer. */
export type IntakeWorkspaceOps = {
  getProjectGroups(): ProjectGroup[]
  getFolderWorkspaces(): FolderWorkspace[]
  getScheduleItems(): ScheduleItem[]
  getAllWorktreeMeta(): Record<string, WorktreeMeta>
  createProjectGroup(input: IntakeWorkCreateInput): Promise<ProjectGroup>
  /** A blank date clears the field. */
  setWorkDueDate(groupId: string, dueDate: string): Promise<ProjectGroup | null>
  /** Replaces the list; writes the Store before the promise settles, so callers read and write in one tick. */
  setWorkLinkedSources(
    groupId: string,
    linkedSources: WorkLinkedSource[]
  ): Promise<ProjectGroup | null>
  /** Why (N10): deleting a Work leaves its document folder's terminals open on a folder that may vanish. */
  countOpenTerminals(workspaceKey: string): number
  deleteProjectGroup(groupId: string): Promise<{ deleted: boolean }>
  createFolderWorkspace(input: {
    projectGroupId: string
    name: string
    folderPath: string
  }): Promise<FolderWorkspace>
  createScheduleItem(input: {
    title: string
    date: string
    time?: string
    projectGroupId?: string | null
    intakeProvenance: IntakeProvenance
  }): Promise<ScheduleItem>
  deleteScheduleItem(itemId: string): Promise<{ deleted: boolean }>
  setProjectGroupIntakeProvenance(
    groupId: string,
    provenance: IntakeProvenance | null
  ): ProjectGroup | null
  setScheduleItemIntakeProvenance(
    itemId: string,
    provenance: IntakeProvenance | null
  ): ScheduleItem | null
}

export type IntakeCandidateStore = Pick<
  Store,
  | 'getIntakeState'
  | 'getIntakeSettings'
  | 'updateIntakeSettings'
  | 'addIntakeCandidates'
  | 'removeIntakeCandidates'
  | 'updateIntakeCandidate'
  | 'recordIntakeRound'
  | 'addDismissedIntakeRefs'
  | 'flushOrThrow'
  | 'getProjectGroups'
  | 'getScheduleItems'
  | 'getWorkRoomSends'
  | 'addWorkRoomSend'
  | 'updateWorkRoomSend'
>
