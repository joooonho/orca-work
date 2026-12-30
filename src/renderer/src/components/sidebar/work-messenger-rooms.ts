import { workRoomNotifyMode, type WorkLinkedSource } from '../../../../shared/work-linked-sources'
import { isSameRoom, type LinkableRoom } from '../../../../shared/work-room-links'
import { WORK_ROOM_CATCH_UP_DAYS } from '../../../../shared/work-room-timeouts'

export function filterLinkableRooms(rooms: readonly LinkableRoom[], query: string): LinkableRoom[] {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) {
    return [...rooms]
  }
  return rooms.filter(
    (room) =>
      room.label.toLocaleLowerCase().includes(needle) ||
      room.ref.toLocaleLowerCase().includes(needle)
  )
}

/** Rooms in `next` that `previous` did not link. */
export function newlyLinkedRooms(
  previous: readonly WorkLinkedSource[],
  next: readonly WorkLinkedSource[]
): WorkLinkedSource[] {
  return next.filter((room) => !previous.some((entry) => isSameRoom(entry, room)))
}

export function roomDisplayName(room: Pick<WorkLinkedSource, 'label' | 'ref'>): string {
  return room.label || room.ref
}

/**
 * A fresh cache's first days, fetched right after the link is saved so the PM's first
 * search does not spend its budget on it. Never awaited: a failed load leaves
 * the link saved and the first search catches the room up instead.
 */
export function prefetchLinkedRooms(
  groupId: string,
  rooms: readonly Pick<WorkLinkedSource, 'ref'>[]
): void {
  for (const room of rooms) {
    void Promise.resolve()
      .then(() =>
        window.api.intake.loadWorkRoom({ groupId, room: room.ref, days: WORK_ROOM_CATCH_UP_DAYS })
      )
      .then((result) => {
        if (!result.ok) {
          console.warn(`[work-rooms] prefetch of ${room.ref} skipped: ${result.message}`)
        }
      })
      .catch((error: unknown) => {
        console.warn(`[work-rooms] prefetch of ${room.ref} failed:`, error)
      })
  }
}

function sameNotice(a: WorkLinkedSource, b: WorkLinkedSource): boolean {
  const wordsA = a.notifyKeywords ?? []
  const wordsB = b.notifyKeywords ?? []
  return (
    workRoomNotifyMode(a) === workRoomNotifyMode(b) &&
    wordsA.length === wordsB.length &&
    wordsA.every((word, index) => word === wordsB[index])
  )
}

/**
 * The draft's rooms with the notice settings changed outside the open pane
 * (`orca work room-config`) since `base` was stored, so saving the pane does not
 * write the old ones back. A room whose notices the user edited keeps the edit.
 * Returns `draft` itself when nothing changed.
 */
export function rebaseRoomNotices(
  draft: readonly WorkLinkedSource[],
  base: readonly WorkLinkedSource[],
  stored: readonly WorkLinkedSource[]
): readonly WorkLinkedSource[] {
  let changed = false
  const next = draft.map((room) => {
    const before = base.find((entry) => isSameRoom(entry, room))
    const now = stored.find((entry) => isSameRoom(entry, room))
    if (!before || !now || !sameNotice(room, before) || sameNotice(before, now)) {
      return room
    }
    changed = true
    const { notify: _notify, notifyKeywords: _keywords, ...rest } = room
    return {
      ...rest,
      ...(now.notify ? { notify: now.notify } : {}),
      ...(now.notifyKeywords ? { notifyKeywords: [...now.notifyKeywords] } : {})
    }
  })
  return changed ? next : draft
}
