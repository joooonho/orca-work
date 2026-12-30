import type { WorkRoomMessageId } from './work-room-message-id'
import type { WorkRoomGroupSummary, WorkRoomIdentity } from './work-room-types'

/** The PM's own send, or a draft the user sends from the Orca screen (23 §10-5, E4). */
export const WORK_ROOM_SEND_MODES = ['direct', 'review'] as const
export type WorkRoomSendMode = (typeof WORK_ROOM_SEND_MODES)[number]

export const WORK_ROOM_SEND_STATES = [
  /** A draft only the user can send or discard, from the Orca screen. */
  'pending-review',
  /** Queued behind another send to the room, or running the connector's send. */
  'sending',
  'sent',
  /** Nothing went out. */
  'failed',
  /** The send ran but its outcome never came back; the user checks the messenger, nobody resends. */
  'unknown',
  'discarded'
] as const
export type WorkRoomSendState = (typeof WORK_ROOM_SEND_STATES)[number]

/** Records retention may drop; a draft or an in-flight send is never pruned. */
export const WORK_ROOM_SEND_FINISHED_STATES: readonly WorkRoomSendState[] = [
  'sent',
  'failed',
  'unknown',
  'discarded'
]

/** Each state's only successors, so a record never moves backwards. */
export const WORK_ROOM_SEND_TRANSITIONS: Record<WorkRoomSendState, readonly WorkRoomSendState[]> = {
  'pending-review': ['sending', 'discarded'],
  sending: ['sent', 'failed', 'unknown'],
  sent: [],
  failed: [],
  unknown: [],
  discarded: []
}

/** Finished records kept per Work; pending drafts never count against it. */
export const WORK_ROOM_SENDS_KEPT_PER_WORK = 200

// Why: drafts are never pruned, so a PM drafting in a loop would pile them up unseen; past this it must ask the user.
export const WORK_ROOM_SEND_PENDING_MAX = 20

// Why: bounds the stored log; below the connector's 32,000 (23 S1), so this is the limit a user actually meets.
export const WORK_ROOM_SEND_TEXT_MAX_CHARS = 20_000

/** Characters as the CLI and the connector count them: code points, not UTF-16 units. */
export function countWorkRoomSendChars(text: string): number {
  return Array.from(text).length
}

/** The PM asked for review, or asked to send directly in a room whose direct sending is off. */
export const WORK_ROOM_SEND_REVIEW_REASONS = ['requested', 'direct-send-off'] as const
export type WorkRoomSendReviewReason = (typeof WORK_ROOM_SEND_REVIEW_REASONS)[number]

/** The portal's answer as the connector reports it (contract §5); null where the connector left a field out. */
export type WorkRoomSendPortal = {
  status: number
  code: string | null
  messageId: WorkRoomMessageId | null
  /** The portal's JSON, or the first 4 KB as a string when it was not JSON or was longer. */
  body: unknown
  /** True when `body` is that cut string. */
  bodyTruncated: boolean
}

export type WorkRoomSendError = {
  /** The connector's error.kind (too-long, auth-required, network, …) or Orca's own (timeout, room-not-linked, …). */
  kind: string
  message: string
  /** `unknown` when the request may have reached the portal. */
  delivered: 'no' | 'unknown'
  /** too-long: the connector's limit in characters. */
  limit?: number
}

/** The terminal that asked for a send (36). */
export type WorkRoomSendSender = {
  paneKey: string
  handle: string | null
  /** The `send` grant that let it skip review; null when the room's own setting or a review decided. */
  grantId: string | null
}

export type WorkRoomSendRecord = {
  id: string
  workId: string
  room: WorkRoomIdentity
  mode: WorkRoomSendMode
  /** Null for a direct send. */
  reviewReason: WorkRoomSendReviewReason | null
  state: WorkRoomSendState
  /** The PM's text, as it asked. */
  text: string
  /** The user's edit of a draft, sent instead of `text`; null when sent as the PM wrote it. */
  editedText: string | null
  /** What the connector sends, its AI mark included: from the dry-run, then from the send itself. */
  sentText: string | null
  /** The client message number Orca gave the connector; one per record. */
  cmid: number
  createdAt: number
  /** When the user sent or discarded the draft; a direct send is decided when it is made. */
  decidedAt: number | null
  /** When the connector's send started; a `sending` record without it never reached the connector. */
  attemptedAt: number | null
  sentAt: number | null
  portal: WorkRoomSendPortal | null
  error: WorkRoomSendError | null
  /** Absent on records older than 36 and on sends not asked from an Orca terminal. */
  sentBy?: WorkRoomSendSender
}

export type WorkRoomSendStart = { send: WorkRoomSendRecord }

/** Fields a later step may set; identity, text, and cmid never change after creation. */
export type WorkRoomSendChanges = Partial<
  Omit<
    WorkRoomSendRecord,
    'id' | 'workId' | 'room' | 'mode' | 'text' | 'cmid' | 'createdAt' | 'sentBy'
  >
>

export type WorkRoomSendsView = {
  group: WorkRoomGroupSummary
  /** Oldest first, the order to review them in. */
  pending: WorkRoomSendRecord[]
  /** Everything else, newest first, at most `limit`. */
  recent: WorkRoomSendRecord[]
}

/** `workRoomSends:changed`, for the S3 review card, history list, and desktop notifications. */
export type WorkRoomSendChangedEvent = {
  groupId: string
  send: WorkRoomSendRecord
  /** Null when the record was just created. */
  previousState: WorkRoomSendState | null
  /** Drafts of this Work waiting for the user. */
  pendingCount: number
}

/** The screen's call when the user sends a draft; `text` is the edited body, without the AI mark. */
export type WorkRoomSendApproveRequest = { sendId: string; text?: string }

/** A draft and the Work it belongs to, for the screen that reviews every Work's drafts at once. */
export type WorkRoomPendingDraft = {
  work: { id: string; name: string }
  send: WorkRoomSendRecord
}

export type WorkRoomPendingDraftsView = {
  /** Oldest first across all Works. */
  drafts: WorkRoomPendingDraft[]
}

/** Where a send notification leads when clicked. */
export type WorkRoomSendOpenTarget = { view: 'drafts' } | { view: 'history'; groupId: string }

export type WorkRoomDirectSendView = {
  groupId: string
  room: WorkRoomIdentity
  allowDirectSend: boolean
}
