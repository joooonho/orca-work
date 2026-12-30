import { join } from 'node:path'
import type { ProjectGroup } from '../../shared/types'
import type { IntakeSettings } from '../../shared/intake-types'
import type { WorkRoomMessageId } from '../../shared/work-room-message-id'
import type { WorkRoomSendRecord } from '../../shared/work-room-send-types'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { normalizeEchoText, type RoomEcho } from './work-room-notice'
import type { WorkRoomGrantService } from './work-room-grant-service'
import type { WorkRoomService } from './work-room-service'
import { WorkRoomCursorStore } from './work-room-watch-cursors'
import { WorkRoomWatcher, type WatchedRoom } from './work-room-watcher'

type WatcherStore = {
  getProjectGroups: () => ProjectGroup[]
  getIntakeSettings: () => IntakeSettings
  getWorkRoomSends: () => WorkRoomSendRecord[]
}

type WatcherRuntime = Pick<
  OrcaRuntimeService,
  'getOrchestrationDb' | 'deliverPendingMessagesForHandle' | 'notifyMessageArrived'
>

type WatcherGrants = Pick<WorkRoomGrantService, 'sweep' | 'receivers'>

/**
 * Linked rooms of the configured connector with the agents granted on them (36).
 * Who hears is decided by grants only; no agent is guessed as the Work's PM.
 */
export function watchedRooms(store: WatcherStore, grants: WatcherGrants): WatchedRoom[] {
  const connectorId = store.getIntakeSettings().connectorId
  grants.sweep()
  return store.getProjectGroups().flatMap((group) =>
    (group.linkedSources ?? [])
      .filter((room) => room.connectorId === connectorId)
      .flatMap((room) => {
        const receivers = grants.receivers({
          workId: group.id,
          connectorId: room.connectorId,
          roomRef: room.ref
        })
        return receivers.length > 0 ? [{ groupId: group.id, room, receivers }] : []
      })
  )
}

/** Ids and texts of what this Orca sent to the room: the echo guard. */
export function roomEcho(
  sends: readonly WorkRoomSendRecord[],
  groupId: string,
  ref: string
): RoomEcho {
  const ids = new Set<WorkRoomMessageId>()
  const texts = new Set<string>()
  for (const send of sends) {
    if (send.workId !== groupId || send.room.ref !== ref || send.attemptedAt === null) {
      continue
    }
    if (send.portal?.messageId != null) {
      ids.add(send.portal.messageId)
    }
    for (const text of [send.sentText, send.editedText, send.text]) {
      if (text) {
        texts.add(normalizeEchoText(text))
      }
    }
  }
  return { ids, texts }
}

export function createWorkRoomWatcher(deps: {
  store: WatcherStore
  rooms: Pick<WorkRoomService, 'recent'>
  grants: WatcherGrants
  runtime: WatcherRuntime
  userDataDir: string
  isForeground: () => boolean
  /** Wakes a worktree's hibernated agents (the renderer owns the wake). */
  wake?: (worktreeId: string) => void
}): WorkRoomWatcher {
  const { store, runtime } = deps
  return new WorkRoomWatcher({
    listRooms: () => watchedRooms(store, deps.grants),
    recent: (key, since, limit) => deps.rooms.recent(key, since, limit),
    echo: (groupId, ref) => roomEcho(store.getWorkRoomSends(), groupId, ref),
    // Why: the same three calls orchestration.send makes; the orchestration module itself is untouched.
    deliver: ({ from, to, subject, body }) => {
      const message = runtime
        .getOrchestrationDb()
        .insertMessage({ from, to, subject, body, type: 'status', priority: 'normal' })
      runtime.deliverPendingMessagesForHandle(to)
      runtime.notifyMessageArrived(to, message.type)
    },
    wake: deps.wake,
    cursors: new WorkRoomCursorStore(join(deps.userDataDir, 'work-room-watch-cursors.json')),
    isForeground: deps.isForeground,
    log: (message) => console.warn(`[work-room-watcher] ${message}`)
  })
}
