import type { WorkRoomDirectSendView } from '../../shared/work-room-send-types'
import type { WorkRoomResult } from '../../shared/work-room-types'
import type { IntakeCandidateStore, IntakeWorkspaceOps } from '../intake/intake-workspace-ops'
import { findWork, workRoomFailure, workRoomIdentity } from './work-room-scope'

export type WorkRoomDirectSendDeps = {
  store: Pick<IntakeCandidateStore, 'getProjectGroups'>
  /** Must write the Store before its promise settles, as `projectGroup.update` does. */
  ops: Pick<IntakeWorkspaceOps, 'setWorkLinkedSources'>
}

export type WorkRoomDirectSendRequest = { groupId: string; room: string; allow: boolean }

/**
 * Turns one linked room's direct sending on or off; the screen's toggle only,
 * never an RPC. It changes that room in the list the Store holds now, so a room
 * linked meanwhile (by `orca work room-link`, say) is never written away.
 */
export async function setWorkRoomDirectSend(
  deps: WorkRoomDirectSendDeps,
  request: WorkRoomDirectSendRequest
): Promise<WorkRoomResult<WorkRoomDirectSendView>> {
  const work = findWork(deps.store.getProjectGroups(), request.groupId)
  if ('ok' in work) {
    return work
  }
  const current = work.linkedSources ?? []
  const room = current.find((source) => source.ref === request.room)
  if (!room) {
    return workRoomFailure(
      'room-not-linked',
      'room-not-linked',
      `Room ${request.room} is not linked to Work "${work.name}".`
    )
  }
  const view = (allowDirectSend: boolean): WorkRoomResult<WorkRoomDirectSendView> => ({
    ok: true,
    groupId: work.id,
    room: workRoomIdentity(room),
    allowDirectSend
  })
  if (room.allowDirectSend === request.allow) {
    return view(room.allowDirectSend)
  }
  // Why: `work` was read in this same tick, so no other Work update lands between that read and this write.
  const saved = await deps.ops.setWorkLinkedSources(
    work.id,
    current.map((source) =>
      source === room ? { ...source, allowDirectSend: request.allow } : source
    )
  )
  const kept = saved?.linkedSources?.find((source) => source.ref === request.room)
  if (!kept) {
    return workRoomFailure(
      'failed',
      'link-not-saved',
      `The Work update did not keep room ${request.room}.`
    )
  }
  return view(kept.allowDirectSend)
}
