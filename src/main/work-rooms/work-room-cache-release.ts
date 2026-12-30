import type { ProjectGroup } from '../../shared/types'
import type { WorkLinkedSource } from '../../shared/work-linked-sources'
import { getWorkStatus } from '../../shared/work-status'
import type { WorkRoomAttachmentRelease } from './work-room-attachments'

/** A connector's room cache is named by the connector and its fetchKey. */
export type WorkRoomCacheKey = { connectorId: string; fetchKey: string }

type WorkRoomHolder = Pick<ProjectGroup, 'status' | 'linkedSources'>

function sameCache(left: WorkRoomCacheKey, right: WorkRoomCacheKey): boolean {
  return left.connectorId === right.connectorId && left.fetchKey === right.fetchKey
}

/** E2: every room of a Work that just completed, else the rooms the update unlinked. */
export function workRoomReleaseCandidates(
  before: WorkRoomHolder,
  after: WorkRoomHolder
): WorkLinkedSource[] {
  const previous = before.linkedSources ?? []
  const next = after.linkedSources ?? []
  if (getWorkStatus(before) !== 'completed' && getWorkStatus(after) === 'completed') {
    return [...previous, ...next]
  }
  return previous.filter((source) => !next.some((kept) => sameCache(kept, source)))
}

/** The candidates no unfinished Work still links; a room shared with an open Work keeps its cache. */
export function findReleasedWorkRooms(
  candidates: readonly WorkLinkedSource[],
  groups: readonly WorkRoomHolder[]
): WorkRoomCacheKey[] {
  const held = groups
    .filter((group) => getWorkStatus(group) !== 'completed')
    .flatMap((group) => group.linkedSources ?? [])
  const released: WorkRoomCacheKey[] = []
  for (const { connectorId, fetchKey } of candidates) {
    const key = { connectorId, fetchKey }
    if (
      !held.some((source) => sameCache(source, key)) &&
      !released.some((r) => sameCache(r, key))
    ) {
      released.push(key)
    }
  }
  return released
}

/** Both Store write paths (desktop IPC and the runtime) end in the Store, so the hook sits there. */
export function connectWorkRoomCacheRelease(
  store: {
    onWorkRoomsReleased(listener: (rooms: WorkRoomCacheKey[]) => void): () => void
    onWorkRoomAttachmentsReleased(
      listener: (release: WorkRoomAttachmentRelease) => void
    ): () => void
  },
  rooms: {
    forget(rooms: readonly WorkRoomCacheKey[]): Promise<void>
    attachments: { release(release: WorkRoomAttachmentRelease): Promise<void> }
  }
): () => void {
  const disposers = [
    store.onWorkRoomsReleased((released) => {
      void rooms.forget(released)
    }),
    store.onWorkRoomAttachmentsReleased((release) => {
      void rooms.attachments.release(release)
    })
  ]
  return () => {
    for (const dispose of disposers) {
      dispose()
    }
  }
}
