import type { ProjectGroup } from '../../shared/types'
import type { WorkLinkedSource } from '../../shared/work-linked-sources'
import { WORK_ROOM_LINK_PATHS } from '../../shared/work-room-links'
import type {
  WorkRoomFailure,
  WorkRoomFailureReason,
  WorkRoomIdentity
} from '../../shared/work-room-types'
import type { ConnectorFailure } from '../intake/connector-output'

export const WORK_ROOM_LOGIN_HINT =
  "The portal session has expired. Log in again in Orca's intake hub (연동 허브), then retry."

export function workRoomFailure(
  reason: WorkRoomFailureReason,
  errorKind: string,
  message: string
): WorkRoomFailure {
  return { ok: false, reason, errorKind, message }
}

export function toWorkRoomFailure(failure: ConnectorFailure): WorkRoomFailure {
  if (failure.exitClass === 'auth-required') {
    return workRoomFailure('auth-required', failure.errorKind, WORK_ROOM_LOGIN_HINT)
  }
  if (failure.errorKind === 'busy') {
    return workRoomFailure('busy', failure.errorKind, failure.message)
  }
  if (failure.errorKind === 'not-configured' || failure.errorKind === 'connector-missing') {
    return workRoomFailure('not-configured', failure.errorKind, failure.message)
  }
  if (failure.errorKind === 'not-found') {
    return workRoomFailure('not-found', failure.errorKind, failure.message)
  }
  return workRoomFailure('failed', failure.errorKind, failure.message)
}

/** A room linked through another connector than the configured one; its fetchKey means nothing to this one. */
export function connectorMismatchFailure(room: Pick<WorkLinkedSource, 'ref' | 'connectorId'>) {
  return workRoomFailure(
    'failed',
    'connector-mismatch',
    `Room ${room.ref} was linked through connector ${room.connectorId}, which is not the configured connector.`
  )
}

export function workRoomIdentity(
  source: Pick<WorkLinkedSource, 'ref' | 'label' | 'kind'>
): WorkRoomIdentity {
  return { ref: source.ref, label: source.label, kind: source.kind }
}

export type WorkRoomScope = { group: ProjectGroup; rooms: WorkLinkedSource[] }

/** Folder-scan groups share the type but are not Works. */
export function findWork(
  groups: readonly ProjectGroup[],
  groupId: string
): ProjectGroup | WorkRoomFailure {
  return (
    groups.find((entry) => entry.id === groupId && !entry.parentPath) ??
    workRoomFailure('not-found', 'work-not-found', `No Work with id ${groupId}`)
  )
}

/**
 * The Work and the rooms a call may touch. A ref is only ever looked up among
 * the Work's own linked rooms, so an unlinked room cannot be named into reach.
 */
export function resolveWorkRoomScope(
  groups: readonly ProjectGroup[],
  request: { groupId: string; room?: string }
): WorkRoomScope | WorkRoomFailure {
  const group = findWork(groups, request.groupId)
  if ('ok' in group) {
    return group
  }
  const linked = group.linkedSources ?? []
  if (linked.length === 0) {
    return workRoomFailure(
      'room-not-linked',
      'no-linked-rooms',
      `Work "${group.name}" has no linked messenger rooms; ${WORK_ROOM_LINK_PATHS}.`
    )
  }
  const rooms = request.room ? linked.filter((source) => source.ref === request.room) : linked
  if (rooms.length === 0) {
    return workRoomFailure(
      'room-not-linked',
      'room-not-linked',
      `Room ${request.room} is not linked to Work "${group.name}". Linked rooms: ${linked.map((source) => source.ref).join(', ')}.`
    )
  }
  return { group, rooms: rooms.slice(0, request.room ? 1 : undefined) }
}
