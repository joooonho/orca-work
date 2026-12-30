import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import {
  FIRST_WORK_ROOM_MESSAGE_ID,
  compareWorkRoomMessageIds,
  toWorkRoomMessageId,
  type WorkRoomMessageId
} from '../../shared/work-room-message-id'
import type { WorkRoomMessage } from '../../shared/work-room-types'

/** Where the watcher stopped reading a room; survives restarts so nothing is reported twice. */
export type RoomCursor = {
  lastId: WorkRoomMessageId
  /** `+09:00` time of that message; its KST day is where the next read starts. */
  lastAt: string | null
  /** The user's sender name in this room, learned from their own (`mine`) messages. */
  userName?: string
}

type NewestMessage = Pick<WorkRoomMessage, 'id' | 'at'> | null

export function isPastCursor(newest: NewestMessage, cursor: RoomCursor | undefined): boolean {
  const lastId = cursor?.lastId ?? FIRST_WORK_ROOM_MESSAGE_ID
  return newest !== null && compareWorkRoomMessageIds(newest.id, lastId) > 0
}

/** Moves to the newest message read; never moves back. */
export function advanceCursor(
  cursor: RoomCursor | undefined,
  newest: NewestMessage,
  userName: string | undefined
): RoomCursor {
  const place =
    newest && isPastCursor(newest, cursor)
      ? { lastId: newest.id, lastAt: newest.at }
      : { lastId: cursor?.lastId ?? FIRST_WORK_ROOM_MESSAGE_ID, lastAt: cursor?.lastAt ?? null }
  return { ...place, ...(userName ? { userName } : {}) }
}

export type CursorFiles = {
  read: (path: string) => string | null
  write: (path: string, text: string) => void
}

const nodeFiles: CursorFiles = {
  read: (path) => {
    try {
      return readFileSync(path, 'utf8')
    } catch {
      return null
    }
  },
  write: (path, text) => {
    mkdirSync(dirname(path), { recursive: true })
    // Why: write-then-rename so a crash mid-write never leaves a half file that resets every cursor.
    writeFileSync(`${path}.tmp`, text, 'utf8')
    renameSync(`${path}.tmp`, path)
  }
}

/** Files saved before portal 4.0 keep `lastId` as a number. */
function toCursor(value: unknown): RoomCursor | null {
  const raw = value as Partial<RoomCursor> | null
  const lastId = toWorkRoomMessageId(raw?.lastId)
  return raw && lastId !== null && (raw.lastAt === null || typeof raw.lastAt === 'string')
    ? { ...raw, lastId, lastAt: raw.lastAt }
    : null
}

const CURSOR_FILE_VERSION = 2

type CursorFileV2 = {
  version: typeof CURSOR_FILE_VERSION
  /** Per room (`connectorId:fetchKey`): the last message read and the user's name there. */
  rooms: Record<string, RoomCursor>
  /** Per room and receiver (`connectorId:fetchKey#grantId`): what that agent was last told about. */
  receivers: Record<string, RoomCursor>
}

function readCursors(source: unknown, into: Map<string, RoomCursor>): void {
  if (!source || typeof source !== 'object') {
    return
  }
  for (const [key, value] of Object.entries(source)) {
    const cursor = toCursor(value)
    if (cursor) {
      into.set(key, cursor)
    }
  }
}

/** `connectorId:fetchKey#grantId`: one agent's place in one room. */
export function receiverCursorKey(roomKey: string, grantId: string): string {
  return `${roomKey}#${grantId}`
}

/**
 * Cursors per room and per room × receiver (36), in one small JSON file. The
 * old flat file (one cursor per room, for the single PM) loads as room cursors:
 * it keeps the user's name in each room, while every receiver starts fresh.
 */
export class WorkRoomCursorStore {
  private readonly rooms = new Map<string, RoomCursor>()
  private readonly receivers = new Map<string, RoomCursor>()

  constructor(
    private readonly path: string,
    private readonly files: CursorFiles = nodeFiles
  ) {
    try {
      const parsed = JSON.parse(files.read(path) ?? '{}') as Record<string, unknown>
      if (parsed.version === CURSOR_FILE_VERSION) {
        readCursors(parsed.rooms, this.rooms)
        readCursors(parsed.receivers, this.receivers)
      } else {
        readCursors(parsed, this.rooms)
        if (this.rooms.size > 0) {
          this.save()
        }
      }
    } catch {
      // A corrupt file only means rooms are seeded again (no flood: seeding reports nothing).
    }
  }

  getRoom(roomKey: string): RoomCursor | undefined {
    return this.rooms.get(roomKey)
  }

  setRoom(roomKey: string, cursor: RoomCursor): void {
    this.rooms.set(roomKey, cursor)
    this.save()
  }

  getReceiver(key: string): RoomCursor | undefined {
    return this.receivers.get(key)
  }

  setReceiver(key: string, cursor: RoomCursor): void {
    this.receivers.set(key, cursor)
    this.save()
  }

  /** Forgets receivers whose grant is gone, so a later grant starts fresh and the file stays small. */
  retainReceivers(keep: ReadonlySet<string>): void {
    let changed = false
    for (const key of this.receivers.keys()) {
      if (!keep.has(key)) {
        this.receivers.delete(key)
        changed = true
      }
    }
    if (changed) {
      this.save()
    }
  }

  private save(): void {
    const file: CursorFileV2 = {
      version: CURSOR_FILE_VERSION,
      rooms: Object.fromEntries(this.rooms),
      receivers: Object.fromEntries(this.receivers)
    }
    this.files.write(this.path, JSON.stringify(file, null, 2))
  }
}
