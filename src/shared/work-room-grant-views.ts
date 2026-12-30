import type { WorkRoomGrantLevel, WorkRoomGrantOrigin } from './work-room-grants'

/** A grant as the CLI and the Work screen show it. */
export type WorkRoomGrantView = {
  id: string
  room: string
  level: WorkRoomGrantLevel
  origin: WorkRoomGrantOrigin
  purpose: string | null
  paneKey: string
  /** The receiver's terminal handle now, null when it is asleep or gone. */
  handle: string | null
  state: WorkRoomGrantReceiverState
  createdAt: number
  expiresAt: number | null
}

/** live: has a running terminal. sleeping: hibernated, notices wait for its wake. absent: neither, for now. */
export const WORK_ROOM_GRANT_RECEIVER_STATES = ['live', 'sleeping', 'absent'] as const
export type WorkRoomGrantReceiverState = (typeof WORK_ROOM_GRANT_RECEIVER_STATES)[number]

type GrantGroup = { id: string; name: string }

export type WorkRoomGrantChange = {
  group: GrantGroup
  room: string
  grant: WorkRoomGrantView
  /** The level this agent had on the room before, null when it had none. */
  previousLevel: WorkRoomGrantLevel | null
}

export type WorkRoomRevokeView = {
  group: GrantGroup
  room: string
  revoked: WorkRoomGrantView[]
}

export type WorkRoomGrantsView = {
  group: GrantGroup
  grants: WorkRoomGrantView[]
}
