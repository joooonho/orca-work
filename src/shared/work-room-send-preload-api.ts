import type {
  WorkRoomDirectSendView,
  WorkRoomPendingDraftsView,
  WorkRoomSendChangedEvent,
  WorkRoomSendOpenTarget,
  WorkRoomSendStart,
  WorkRoomSendsView
} from './work-room-send-types'
import type { WorkRoomResult } from './work-room-types'

/**
 * The user's side of messenger sends (23 S2), for the S3 screen. None of these
 * has a runtime RPC: a PM that could send its own draft would make review
 * meaningless. Each answers `not-available` on a remote runtime instead of rejecting.
 */
export type WorkRoomSendPreloadApi = {
  /** Every draft waiting for review, oldest first, and the Work's other records, newest first. */
  list: (args: { groupId: string }) => Promise<WorkRoomResult<WorkRoomSendsView>>
  /** Every Work's drafts waiting for review, oldest first, each with its Work's name. */
  listPending: () => Promise<WorkRoomResult<WorkRoomPendingDraftsView>>
  /**
   * Sends a draft. `text` is the user's edit without the `[AI 작성]` line, which the connector adds;
   * an edit over the limit answers too-long and leaves the draft waiting. A second call answers already-decided.
   */
  approve: (args: { sendId: string; text?: string }) => Promise<WorkRoomResult<WorkRoomSendStart>>
  discard: (args: { sendId: string }) => Promise<WorkRoomResult<WorkRoomSendStart>>
  /** Changes this one room only, in the list the main process holds then. */
  setDirectSend: (args: {
    groupId: string
    room: string
    allow: boolean
  }) => Promise<WorkRoomResult<WorkRoomDirectSendView>>
  /** Every state change of a record, its creation included (`previousState: null`). */
  onChanged: (callback: (event: WorkRoomSendChangedEvent) => void) => () => void
  /** A clicked send notification asks the window to show its drafts or a Work's send history. */
  onOpenRequested: (callback: (target: WorkRoomSendOpenTarget) => void) => () => void
}
