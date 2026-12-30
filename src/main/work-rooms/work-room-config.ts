import {
  applyWorkRoomConfig,
  changedWorkRoomSettings,
  workRoomSettings,
  type WorkRoomConfigChange,
  type WorkRoomConfigView
} from '../../shared/work-room-config'
import type { WorkRoomResult } from '../../shared/work-room-types'
import { getWorkStatus } from '../../shared/work-status'
import type { IntakeCandidateStore, IntakeWorkspaceOps } from '../intake/intake-workspace-ops'
import { findWork, workRoomFailure, workRoomIdentity } from './work-room-scope'

export type WorkRoomConfigDeps = {
  store: Pick<IntakeCandidateStore, 'getProjectGroups'>
  /** The runtime's Work update: it writes the Store and tells the screen (`repos:changed`). */
  ops: Pick<IntakeWorkspaceOps, 'setWorkLinkedSources'>
}

export type WorkRoomConfigRequest = WorkRoomConfigChange & { groupId: string; room: string }

/**
 * `orca work room-config`: changes one linked room's direct sending and PM
 * notices as the user told the PM to (2026-11-05: no confirmation step). It
 * rewrites that room in the list the Store holds now, so a room linked
 * meanwhile is never written away, and only the fields given change.
 */
export async function setWorkRoomConfig(
  deps: WorkRoomConfigDeps,
  request: WorkRoomConfigRequest
): Promise<WorkRoomResult<WorkRoomConfigView>> {
  const work = findWork(deps.store.getProjectGroups(), request.groupId)
  if ('ok' in work) {
    return work
  }
  const current = work.linkedSources ?? []
  const room = current.find((source) => source.ref === request.room)
  if (!room) {
    const linked = current.map((source) => source.ref).join(', ')
    return workRoomFailure(
      'room-not-linked',
      'room-not-linked',
      `Room ${request.room} is not linked to Work "${work.name}"${linked ? `. Linked rooms: ${linked}` : ''}.`
    )
  }
  const { groupId: _groupId, room: _room, ...change } = request
  const previous = workRoomSettings(room)
  const next = applyWorkRoomConfig(room, change)
  const view = (
    group: typeof work,
    source: typeof room,
    changed: boolean
  ): WorkRoomResult<WorkRoomConfigView> => ({
    ok: true,
    group: { id: group.id, name: group.name, status: getWorkStatus(group) },
    room: { ...workRoomIdentity(source), ...workRoomSettings(source) },
    previous,
    changed
  })
  if (changedWorkRoomSettings(previous, workRoomSettings(next)).length === 0) {
    return view(work, room, false)
  }
  // Why: `work` was read in this same tick, so no other Work update lands between that read and this write.
  const saved = await deps.ops.setWorkLinkedSources(
    work.id,
    current.map((source) => (source === room ? next : source))
  )
  const kept = saved?.linkedSources?.find((source) => source.ref === request.room)
  if (!saved || !kept) {
    return workRoomFailure(
      'failed',
      'config-not-saved',
      `The Work update did not keep room ${request.room}.`
    )
  }
  return view(saved, kept, true)
}
