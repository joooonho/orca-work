import type {
  WorkRoomGrantChange,
  WorkRoomGrantsView,
  WorkRoomRevokeView
} from './work-room-grant-views'
import type { WorkRoomGrantLevel } from './work-room-grants'
import type { WorkRoomResult } from './work-room-types'

/** A running terminal of the Work the user can pick as a room's receiver. */
export type WorkRoomGrantTerminal = {
  handle: string
  title: string | null
  /** Worktree or 문서함 the terminal runs in, for telling same-titled agents apart. */
  workspaceLabel: string
  /** True when an agent (Claude, Codex, …) reports from it. */
  agent: boolean
}

export type WorkRoomGrantTerminalsView = { terminals: WorkRoomGrantTerminal[] }

/**
 * The Work screen's side of room grants (36 item 4). Each answers `not-available`
 * on a remote runtime instead of rejecting.
 */
export type WorkRoomGrantPreloadApi = {
  list: (args: { groupId: string }) => Promise<WorkRoomResult<WorkRoomGrantsView>>
  terminals: (args: { groupId: string }) => Promise<WorkRoomResult<WorkRoomGrantTerminalsView>>
  grant: (args: {
    groupId: string
    room: string
    level: WorkRoomGrantLevel
    terminal: string
  }) => Promise<WorkRoomResult<WorkRoomGrantChange>>
  revoke: (args: {
    groupId: string
    room: string
    grantId: string
  }) => Promise<WorkRoomResult<WorkRoomRevokeView>>
}
