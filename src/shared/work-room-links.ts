import type { IntakeSourceView } from './intake-hub-types'
import {
  WORK_LINKED_SOURCE_KINDS,
  WORK_LINKED_SOURCES_MAX,
  isConnectorRef,
  type WorkLinkedSource
} from './work-linked-sources'

// Why one module: the Work screen, the intake hub, and `orca work room-link` must link by the same rules.

/** A connector room a Work can link; `connectorId` and `linkedAt` are added when it is linked. */
export type LinkableRoom = Pick<WorkLinkedSource, 'source' | 'kind' | 'ref' | 'label' | 'fetchKey'>

type RoomIdentity = Pick<WorkLinkedSource, 'connectorId' | 'source' | 'ref'>

/** Every way a room gets linked, for refusals that name none; an agent links one only when told to. */
export const WORK_ROOM_LINK_PATHS =
  "the user links them in the Work's edit form or with [Link this room to a Work] in the intake hub, or tells you to run `orca work room-link`"

/** The Work screen's group-room warning (ko `WorkMessengerRoomsField.groupWarning`), for the CLI to relay. */
export const WORK_GROUP_ROOM_WARNING =
  '연결한 그룹방의 대화는 동료가 한 말까지 이 일의 에이전트가 읽을 수 있게 됩니다.'

/** Null for a mailbox or a malformed ref, either of which makes the boundary refuse the whole Work update. */
export function linkableRoomOf(view: IntakeSourceView): LinkableRoom | null {
  const kind = WORK_LINKED_SOURCE_KINDS.find((entry) => entry === view.kind)
  if (!kind || !isConnectorRef(view.ref) || !isConnectorRef(view.fetchKey)) {
    return null
  }
  return {
    source: view.source,
    kind,
    ref: view.ref,
    label: view.label.trim(),
    fetchKey: view.fetchKey
  }
}

export function linkableRooms(views: readonly IntakeSourceView[]): LinkableRoom[] {
  return views.flatMap((view) => {
    const room = linkableRoomOf(view)
    return room ? [room] : []
  })
}

/** Same key the store dedupes linked sources by. */
export function isSameRoom(a: RoomIdentity, b: RoomIdentity): boolean {
  return a.connectorId === b.connectorId && a.source === b.source && a.ref === b.ref
}

export function findLinkedRoom(
  linked: readonly WorkLinkedSource[],
  room: Pick<WorkLinkedSource, 'source' | 'ref'>,
  connectorId: string
): WorkLinkedSource | undefined {
  return linked.find((entry) => isSameRoom(entry, { ...room, connectorId }))
}

export function isLinkedSourcesFull(linked: readonly WorkLinkedSource[]): boolean {
  return linked.length >= WORK_LINKED_SOURCES_MAX
}

/** Unchanged when the room is already linked or the Work is full; the store would drop the 31st silently. */
export function linkRoom(
  linked: readonly WorkLinkedSource[],
  room: LinkableRoom,
  connectorId: string,
  linkedAt: number
): WorkLinkedSource[] {
  if (findLinkedRoom(linked, room, connectorId) || isLinkedSourcesFull(linked)) {
    return [...linked]
  }
  return [...linked, { ...room, connectorId, allowDirectSend: false, linkedAt }]
}

export function unlinkRoom(
  linked: readonly WorkLinkedSource[],
  room: RoomIdentity
): WorkLinkedSource[] {
  return linked.filter((entry) => !isSameRoom(entry, room))
}

function roomNameKey(value: string): string {
  return value.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase()
}

/**
 * Rooms named exactly `query`, else the rooms whose name contains it, ignoring case and spacing.
 * Names only: a room's ref and messages never decide a match.
 */
export function matchRoomsByName<T extends Pick<LinkableRoom, 'label'>>(
  rooms: readonly T[],
  query: string
): T[] {
  const needle = roomNameKey(query)
  if (!needle) {
    return []
  }
  const exact = rooms.filter((room) => roomNameKey(room.label) === needle)
  return exact.length > 0 ? exact : rooms.filter((room) => roomNameKey(room.label).includes(needle))
}
