import type { WorkRoomGrantView } from './work-room-grant-views'
import type { WorkLinkedSourceKind, WorkRoomNotifyMode } from './work-linked-sources'
import type { WorkRoomMessageId } from './work-room-message-id'
import type { WorkStatus } from './work-status'

/** One cached messenger message, as the connector's room commands report it. */
export type WorkRoomMessage = {
  id: WorkRoomMessageId
  /** `+09:00` RFC 3339; null when the portal sent no time. */
  at: string | null
  senderSeq: number | null
  sender: string
  /** The user's own message. */
  mine: boolean
  /** Never truncated here; only the CLI's text output shortens it. */
  text: string
  /** Set only when the body was empty; measured as join/leave notices, not attachments (30 §2). */
  empty?: true
  /** A file or image the message carried; `orca work room-attach` fetches it. */
  attachment?: WorkRoomAttachment
  event?: WorkRoomEvent
}

export type WorkRoomAttachment = { name: string; size: number; ext: string; image: boolean }

export const WORK_ROOM_EVENTS = ['ROOMJOIN', 'ROOMLEAVE', 'ROOMKICKOUT'] as const
export type WorkRoomEvent = (typeof WORK_ROOM_EVENTS)[number]

/** What a room's local cache holds; `from` onward is complete. */
export type WorkRoomCoverage = {
  from: string | null
  /** When the last room-sync started. */
  to: string
  count: number
  /** The cache reaches the oldest message the portal keeps; loading more finds nothing. */
  reachedPortalEnd: boolean
}

export type WorkRoomIdentity = {
  ref: string
  label: string
  kind: WorkLinkedSourceKind
}

export const WORK_ROOM_FAILURE_REASONS = [
  /** No intake service: a remote (serve) runtime cannot run the desktop connector. */
  'not-available',
  'not-configured',
  /** The Work, the job, or the `--around` message does not exist. */
  'not-found',
  'room-not-linked',
  /** room-link: the Work already links WORK_LINKED_SOURCES_MAX rooms. */
  'limit-reached',
  /** room-link: a mailbox, or a room whose ref or fetchKey a Work cannot store. */
  'not-linkable',
  /** room-link --query: several rooms match; the failure lists them as candidates. */
  'ambiguous',
  'auth-required',
  'busy',
  /** The text is over Orca's limit or the connector's; nothing was sent or queued. */
  'too-long',
  /** room-attach: the file is over the connector's 50 MiB limit; nothing was saved. */
  'too-large',
  /** A draft the user already sent or discarded. */
  'already-decided',
  /** room-send: the Work already has WORK_ROOM_SEND_PENDING_MAX drafts waiting; no draft was made. */
  'too-many-drafts',
  'failed'
] as const
export type WorkRoomFailureReason = (typeof WORK_ROOM_FAILURE_REASONS)[number]

export type WorkRoomFailure = {
  ok: false
  reason: WorkRoomFailureReason
  /** The connector's or Orca's own kind: busy, network, connector-mismatch, … */
  errorKind: string
  message: string
  /** With `too-long`: the character limit the text went over, so screens need not parse `message`. */
  limit?: number
}

export type WorkRoomResult<T> = ({ ok: true } & T) | WorkRoomFailure

/** Why a search or read went on with the cache it had instead of catching up first. */
export const WORK_ROOM_SYNC_SKIP_REASONS = ['busy', 'budget', 'auth-required', 'failed'] as const
export type WorkRoomSyncSkipReason = (typeof WORK_ROOM_SYNC_SKIP_REASONS)[number]

export type WorkRoomSyncReport =
  | { status: 'synced'; added: { newer: number; older: number }; durationMs: number }
  | { status: 'skipped'; reason: WorkRoomSyncSkipReason; errorKind: string; message: string }

export type WorkRoomsView = {
  group: { id: string; name: string; status: WorkStatus }
  rooms: (WorkRoomIdentity & {
    linkedAt: number
    /** Every agent's sends go out without review; the user turns it on, on the screen or by telling the PM (`room-config`). */
    allowDirectSend: boolean
    /** Real-time notices to the PM, resolved to the default when the room never set one. */
    notify: WorkRoomNotifyMode
    /** Extra words that count as a mention; empty when none. */
    notifyKeywords: string[]
    /** The coverage this app last saw; null until a search, read, or load touched the room. */
    coverage: WorkRoomCoverage | null
    coverageSeenAt: number | null
  })[]
}

export type WorkRoomSearchHit = {
  /** The linked room's ref. */
  room: string
  message: WorkRoomMessage
  /** Oldest first. */
  before: WorkRoomMessage[]
  after: WorkRoomMessage[]
}

export type WorkRoomSearchView = {
  query: string
  rooms: (WorkRoomIdentity & { coverage: WorkRoomCoverage | null; sync: WorkRoomSyncReport })[]
  /** Newest first. */
  hits: WorkRoomSearchHit[]
  /** Matches before `limit` cut the oldest. */
  matched: number
  truncated: boolean
}

export type WorkRoomReadView = {
  room: WorkRoomIdentity & { coverage: WorkRoomCoverage | null; sync: WorkRoomSyncReport }
  /** Oldest first. */
  messages: WorkRoomMessage[]
  truncated: boolean
  /** Pass as `before` to read older cached messages; null when the cache has none. */
  nextBefore: WorkRoomMessageId | null
}

/** The file room-attach saved; open `path` to read it. */
export type WorkRoomAttachView = {
  room: WorkRoomIdentity
  id: WorkRoomMessageId
  /** Absolute; the name keeps its extension so a reader can tell an image by it. */
  path: string
  name: string
  size: number
  image: boolean
  /** The same file was saved before, so nothing was downloaded. */
  reused: boolean
}

export type WorkRoomLoadJob = {
  id: string
  groupId: string
  room: WorkRoomIdentity
  days: number
  state: 'running' | 'done' | 'failed'
  startedAt: number
  finishedAt?: number
  result?: {
    coverage: WorkRoomCoverage
    added: { newer: number; older: number }
    durationMs: number
  }
  failure?: Omit<WorkRoomFailure, 'ok'>
}

export type WorkRoomLoadStart = { job: WorkRoomLoadJob; alreadyRunning: boolean }

export type WorkRoomGroupSummary = { id: string; name: string; status: WorkStatus }

/** A room `room-link --query` matched; `linked` when the Work links it already. */
export type WorkRoomLinkCandidate = WorkRoomIdentity & { linked: boolean }

export type WorkRoomLinkFailure = Omit<WorkRoomFailure, 'ok'> & {
  /** Set when the reason is `ambiguous`. */
  candidates?: WorkRoomLinkCandidate[]
}

export type WorkRoomLinkWarning = {
  kind: 'group-room'
  room: string
  /** The Work screen's own wording, for the PM to relay to the user as is. */
  message: string
}

export type WorkRoomLinkView = {
  group: WorkRoomGroupSummary
  room: WorkRoomIdentity
  /** Nothing was saved and no load started: the Work linked the room already. */
  alreadyLinked: boolean
  /** Rooms the Work links after this call. */
  linkedCount: number
  /** The room-load job fetching the new room's first days; follow it with `work.roomLoadStatus`. */
  load: { jobId: string; days: number; alreadyRunning: boolean } | null
  /** Why that load did not start; the link stays saved and the first search catches the room up. */
  loadFailure?: Omit<WorkRoomFailure, 'ok'>
  warnings: WorkRoomLinkWarning[]
  /**
   * The `read` grant the linking terminal got (36): it hears about the room from now on.
   * Null when the link came from outside a running Orca terminal, so nobody hears about it.
   */
  grant?: WorkRoomGrantView | null
}

/** Listing the connector's rooms can outlast the 30 s socket idle limit, so a link runs as a job. */
export type WorkRoomLinkJob = {
  id: string
  groupId: string
  target: { room: string } | { query: string }
  state: 'running' | 'done' | 'failed'
  startedAt: number
  finishedAt?: number
  result?: WorkRoomLinkView
  failure?: WorkRoomLinkFailure
}

export type WorkRoomUnlinkView = {
  group: WorkRoomGroupSummary
  /** Label and kind are known only when the room was linked. */
  room: Pick<WorkRoomIdentity, 'ref'> & Partial<WorkRoomIdentity>
  /** Nothing was saved: the Work did not link the room. */
  alreadyUnlinked: boolean
  linkedCount: number
  /** The room's cache is being forgotten (E2); false while another unfinished Work still links it. */
  cacheReleased: boolean
}
