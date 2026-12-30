import type { ProjectGroup } from '../../shared/types'
import {
  WORK_ROOM_SEND_PENDING_MAX,
  type WorkRoomPendingDraftsView,
  type WorkRoomSendRecord,
  type WorkRoomSendsView
} from '../../shared/work-room-send-types'
import type { WorkRoomFailure, WorkRoomResult } from '../../shared/work-room-types'
import { getWorkStatus } from '../../shared/work-status'
import { findWork, workRoomFailure } from './work-room-scope'

export type WorkRoomSendsRequest = { groupId: string; room?: string; limit?: number }

const DEFAULT_LIST_LIMIT = 20

const byCreated = (a: WorkRoomSendRecord, b: WorkRoomSendRecord): number =>
  a.createdAt - b.createdAt

/** One Work's drafts (oldest first) and its other records (newest first). */
export function listWorkRoomSends(
  groups: readonly ProjectGroup[],
  records: readonly WorkRoomSendRecord[],
  request: WorkRoomSendsRequest
): WorkRoomResult<WorkRoomSendsView> {
  const work = findWork(groups, request.groupId)
  if ('ok' in work) {
    return work
  }
  const own = records.filter(
    (record) => record.workId === work.id && (!request.room || record.room.ref === request.room)
  )
  return {
    ok: true,
    group: { id: work.id, name: work.name, status: getWorkStatus(work) },
    pending: own.filter((record) => record.state === 'pending-review').sort(byCreated),
    recent: own
      .filter((record) => record.state !== 'pending-review')
      .sort((a, b) => byCreated(b, a))
      .slice(0, request.limit ?? DEFAULT_LIST_LIMIT)
  }
}

/** Every Work's drafts in one list, for the screen that reviews them; a draft of a vanished Work is left out. */
export function listPendingWorkRoomDrafts(
  groups: readonly ProjectGroup[],
  records: readonly WorkRoomSendRecord[]
): WorkRoomResult<WorkRoomPendingDraftsView> {
  const names = new Map(
    groups.filter((group) => !group.parentPath).map((group) => [group.id, group.name])
  )
  return {
    ok: true,
    drafts: records
      .filter((record) => record.state === 'pending-review' && names.has(record.workId))
      .sort(byCreated)
      .map((send) => ({ work: { id: send.workId, name: names.get(send.workId) ?? '' }, send }))
  }
}

/** Null while the Work may take another draft. */
export function pendingDraftLimitFailure(
  records: readonly WorkRoomSendRecord[],
  work: Pick<ProjectGroup, 'id' | 'name'>
): WorkRoomFailure | null {
  const pending = records.filter(
    (record) => record.workId === work.id && record.state === 'pending-review'
  ).length
  if (pending < WORK_ROOM_SEND_PENDING_MAX) {
    return null
  }
  return workRoomFailure(
    'too-many-drafts',
    'too-many-drafts',
    `Work "${work.name}" already has ${pending} drafts waiting for the user's review (at most ${WORK_ROOM_SEND_PENDING_MAX}); no draft was made and nothing was sent.`
  )
}
