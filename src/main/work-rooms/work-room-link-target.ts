import {
  INTAKE_ALL_SOURCES_UNSUPPORTED_ERROR_KIND,
  type IntakeConnectorCallFailure,
  type IntakeSourceView
} from '../../shared/intake-hub-types'
import type { WorkLinkedSource } from '../../shared/work-linked-sources'
import {
  findLinkedRoom,
  linkableRooms,
  matchRoomsByName,
  type LinkableRoom
} from '../../shared/work-room-links'
import type {
  WorkRoomFailure,
  WorkRoomLinkFailure,
  WorkRoomLinkJob
} from '../../shared/work-room-types'
import { linkRefused, type WorkRoomLinkOutcome } from './work-room-link-jobs'
import { WORK_ROOM_LOGIN_HINT, workRoomIdentity } from './work-room-scope'

type LinkTarget = WorkRoomLinkJob['target']
/** Which list was searched: the connector's default (recent) one, or `sources --all`. */
export type LinkListing = { scope: 'recent' } | { scope: 'all'; complete: boolean }
type PickedLinkTarget =
  | { ok: true; room: LinkableRoom }
  | Extract<WorkRoomLinkOutcome, { ok: false }>

function notLinkable(view: IntakeSourceView): Omit<WorkRoomFailure, 'ok'> {
  const name = view.label.trim() || view.ref
  return view.kind === 'mailbox'
    ? {
        reason: 'not-linkable',
        errorKind: 'mailbox',
        message: `${name} is a mailbox; a Work links messenger rooms only.`
      }
    : {
        reason: 'not-linkable',
        errorKind: 'invalid-room',
        message: `${name} (${view.ref}) has no room key a Work can store, so it cannot be linked.`
      }
}

function notFound(
  views: readonly IntakeSourceView[],
  missing: string,
  listing: LinkListing
): Omit<WorkRoomFailure, 'ok'> {
  if (listing.scope === 'recent') {
    return {
      reason: 'not-found',
      errorKind: 'room-not-found',
      message: `${missing} is in the connector's list of recent rooms; nothing was linked.`
    }
  }
  const count = views.filter((view) => view.kind !== 'mailbox').length
  const partial = listing.complete
    ? ''
    : ` The connector stopped at its page limit, so rooms past those ${count} were not checked.`
  return {
    reason: 'not-found',
    errorKind: 'room-not-found',
    message: `${missing} is among all ${count} rooms the connector lists either; nothing was linked.${partial}`
  }
}

/** By ref, or by name among the rooms the connector lists; the rules the Work screen's picker applies. */
export function pickLinkTarget(
  views: readonly IntakeSourceView[],
  target: LinkTarget,
  linked: readonly WorkLinkedSource[],
  connectorId: string,
  listing: LinkListing = { scope: 'recent' }
): PickedLinkTarget {
  if ('room' in target) {
    const named = views.filter((view) => view.ref === target.room)
    const room = linkableRooms(named)[0]
    if (room) {
      return { ok: true, room }
    }
    return linkRefused(
      named.length > 0 ? notLinkable(named[0]) : notFound(views, `No room ${target.room}`, listing)
    )
  }
  const matches = matchRoomsByName(linkableRooms(views), target.query)
  if (matches.length === 1) {
    return { ok: true, room: matches[0] }
  }
  if (matches.length > 1) {
    return linkRefused({
      reason: 'ambiguous',
      errorKind: 'several-rooms-match',
      message: `${matches.length} rooms match "${target.query.trim()}"; nothing was linked. Ask the user which one to link, then run room-link again with --room <ref>.`,
      candidates: matches.map((room) => ({
        ...workRoomIdentity(room),
        linked: findLinkedRoom(linked, room, connectorId) !== undefined
      }))
    })
  }
  const unlinkable = matchRoomsByName(views, target.query)
  return linkRefused(
    unlinkable.length > 0
      ? notLinkable(unlinkable[0])
      : notFound(views, `No room named "${target.query.trim()}"`, listing)
  )
}

export function roomListFailure(failure: IntakeConnectorCallFailure): Omit<WorkRoomFailure, 'ok'> {
  const message = failure.reason === 'auth-required' ? WORK_ROOM_LOGIN_HINT : failure.message
  return { reason: failure.reason, errorKind: failure.errorKind, message }
}

/** The recent list's miss stays the answer; it only learns why every room could not be checked. */
export function allRoomsFailure(
  failure: IntakeConnectorCallFailure,
  recentMiss: WorkRoomLinkFailure
): WorkRoomLinkFailure {
  if (failure.errorKind === INTAKE_ALL_SOURCES_UNSUPPORTED_ERROR_KIND) {
    return {
      ...recentMiss,
      message: `${recentMiss.message} The connector is too old to list every room, so older rooms were not checked; ask the user to update portal-connector.`
    }
  }
  const listed = roomListFailure(failure)
  return {
    ...listed,
    message: `${recentMiss.message} Listing every room failed, so older rooms were not checked: ${listed.message}`
  }
}
