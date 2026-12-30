/** Candidates an external connector judged from mail and messenger, and what Orca stores about them. */

export type IntakeSourceKind = 'messenger' | 'mail' | (string & {})

export const INTAKE_ROOM_KINDS = ['direct', 'group', 'notice', 'mailbox'] as const
export type IntakeRoomKind = (typeof INTAKE_ROOM_KINDS)[number]

export type IntakeOrigin = {
  /** e.g. 'portal-connector'. */
  connectorId: string
  source: IntakeSourceKind
  /** Opaque reference chosen by the connector. */
  roomRef: string
  roomLabel: string
  roomKind: IntakeRoomKind
  sender: string
  /** ISO 8601 with a timezone offset; absent when the server gave no time. */
  at?: string
  /** References of the messages the candidate was judged from. */
  refs: string[]
  /** At most INTAKE_EXCERPT_MAX_LENGTH characters. */
  excerpt: string
}

export const INTAKE_EXCERPT_MAX_LENGTH = 500

export const INTAKE_CONFIDENCE_LEVELS = ['high', 'medium', 'low'] as const
export type IntakeConfidence = (typeof INTAKE_CONFIDENCE_LEVELS)[number]

export type IntakeDue = {
  /** Calendar date `YYYY-MM-DD`, no timezone (same rule as ScheduleItem.date). */
  date: string
  /** Local wall-clock `HH:mm`. */
  time?: string
  /** The source phrase the date was computed from; without it the date is ungrounded. */
  phrase: string
}

export const INTAKE_REVIEW_REASONS = [
  'duplicate',
  'group-room',
  'mailbox',
  'ungrounded-date',
  'low-confidence'
] as const
export type IntakeReviewReason = (typeof INTAKE_REVIEW_REASONS)[number]

export const INTAKE_CANDIDATE_STATES = [
  'pending',
  'registered',
  'attached',
  'dismissed',
  'reverted',
  'excluded'
] as const
export type IntakeCandidateState = (typeof INTAKE_CANDIDATE_STATES)[number]

export const INTAKE_EXCLUDED_REASONS = [
  'ack-only',
  'not-for-me',
  'no-candidate',
  'no-evidence',
  'excluded-room',
  'dismissed-before',
  'undated-item'
] as const
export type IntakeExcludedReason = (typeof INTAKE_EXCLUDED_REASONS)[number]

export const INTAKE_DUPLICATE_TARGET_KINDS = ['work', 'schedule-item', 'candidate'] as const
export type IntakeDuplicateTargetKind = (typeof INTAKE_DUPLICATE_TARGET_KINDS)[number]

/** `title` = one normalized title contains the other; `date-time` = same date and time only (suspected); `evidence` = a stored candidate judged from the same messages. */
export const INTAKE_DUPLICATE_BASES = ['title', 'date-time', 'evidence'] as const
export type IntakeDuplicateBasis = (typeof INTAKE_DUPLICATE_BASES)[number]

export type IntakeDuplicateOf = {
  kind: IntakeDuplicateTargetKind
  id: string
  title: string
  basis: IntakeDuplicateBasis
}

export const INTAKE_RESULT_KINDS = ['work', 'schedule-item', 'attached'] as const
export type IntakeResultKind = (typeof INTAKE_RESULT_KINDS)[number]

/** `none` = the connector made no candidate from the evidence (a row in the excluded tab). */
export const INTAKE_CANDIDATE_KINDS = ['work', 'item', 'none'] as const
export type IntakeCandidateKind = (typeof INTAKE_CANDIDATE_KINDS)[number]

export type IntakeCandidate = {
  /** Deterministic id from the connector, derived from the evidence refs. */
  id: string
  roundId: string
  kind: IntakeCandidateKind
  title: string
  due?: IntakeDue
  origin: IntakeOrigin
  confidence: IntakeConfidence
  relatedIds?: string[]
  reviewReasons: IntakeReviewReason[]
  duplicateOf?: IntakeDuplicateOf
  excludedReason?: IntakeExcludedReason
  state: IntakeCandidateState
  result?: { kind: IntakeResultKind; id: string }
  createdAt: number
  updatedAt: number
}

export const INTAKE_ROUND_OUTCOMES = [
  'ok',
  'partial',
  'auth-required',
  'failed',
  'nothing-new'
] as const
export type IntakeRoundOutcome = (typeof INTAKE_ROUND_OUTCOMES)[number]

/** What a round may be limited to; a round without one reads every source. */
export const INTAKE_ROUND_SOURCES = ['messenger', 'mail'] as const
export type IntakeRoundSource = (typeof INTAKE_ROUND_SOURCES)[number]

export type IntakeRound = {
  id: string
  connectorId: string
  trigger: 'scheduled' | 'manual'
  /** Set when the round read only this source; absent (as in every older round) means both. */
  source?: IntakeRoundSource
  startedAt: number
  finishedAt?: number
  outcome: IntakeRoundOutcome
  /** The connector's exit code; null when it never ran or was killed. */
  exitCode?: number | null
  /** True once the connector accepted the cursor after the candidates were saved. */
  acked?: boolean
  read: { rooms: number; mails: number }
  deferredRooms?: number
  counts: { candidates: number; excluded: number; registered: number; pending: number }
  errors?: { roomLabel?: string; kind?: string; message: string }[]
  costUsd?: number
}

/** A round the service is running; it reaches `rounds` only once it finishes. */
export type IntakeRunningRound = {
  id: string
  trigger: IntakeRound['trigger']
  source?: IntakeRoundSource
  startedAt: number
}

export type IntakeRunNowResult = IntakeRunningRound & {
  /** True when this call joined a round that was already running instead of starting one. */
  alreadyRunning: boolean
}

export type IntakeRoundLookup =
  | { state: 'running'; running: IntakeRunningRound }
  | { state: 'finished'; round: IntakeRound }

/** One original on a Work or item; R1-3 keeps its candidate so [떼기] can send it back for review. */
export type IntakeProvenanceOrigin = IntakeOrigin & {
  candidateId: string
  roundId: string
  attachedAt: number
  /** The due date this attach filled in, so detaching can clear exactly that value. */
  filledDueDate?: string
}

export const INTAKE_PROVENANCE_KINDS = ['created-by-intake', 'attached-by-intake'] as const

/** Modeled on AutomationWorkspaceProvenance; `attached-by-intake` marks a Work a person made, which revert must not delete. */
export type IntakeProvenance = {
  kind: (typeof INTAKE_PROVENANCE_KINDS)[number]
  connectorId: string
  /** Round and candidate of the first original. */
  roundId: string
  candidateId: string
  createdAt: number
  /** Grows each time another original is attached. */
  origins: IntakeProvenanceOrigin[]
  /** The only files a revert may delete. */
  writtenFiles: string[]
  /** sha256 of the PM guide (CLAUDE.md) the accept wrote; a revert deletes the guide only while it still matches. */
  pmGuideSha256?: string
  /** Folders above the Work folder that the accept created; a revert removes them while empty. */
  createdFolders?: string[]
  /** The base folder at accept time; folder cleanup never reaches it or above, whatever the settings say later. */
  baseFolder?: string
  /** When the [새로] marker was turned off. */
  seenAt?: number
}

/** Persisted under the `intake` key of orca-data.json. */
export type IntakeState = {
  candidates: IntakeCandidate[]
  /** Newest last. */
  rounds: IntakeRound[]
  /** Evidence keys a person dismissed (see intakeRefKey); newest last. */
  dismissedRefs: string[]
}

export const INTAKE_REGISTRATION_LEVELS = ['confirm-all', 'auto-confident', 'auto-all'] as const
export type IntakeRegistrationLevel = (typeof INTAKE_REGISTRATION_LEVELS)[number]

/** 0 = Sunday … 6 = Saturday, matching Date#getUTCDay. */
export type IntakeWeekday = 0 | 1 | 2 | 3 | 4 | 5 | 6

export type IntakeFolderRule = {
  /** Null until configured; a new Work needs it for its document folder. */
  baseFolder: string | null
  /** Segments split on `/`; tokens: {yyyy} {yy} {M} {MM} {week} {title}. */
  subPathFormat: string
  weekStartDay: IntakeWeekday
}

export const INTAKE_UNDATED_ITEM_POLICIES = ['review', 'exclude'] as const
export type IntakeUndatedItemPolicy = (typeof INTAKE_UNDATED_ITEM_POLICIES)[number]

/** Persisted under the `intakeSettings` key of orca-data.json. */
export type IntakeSettings = {
  /** Stamped on every origin; the connector's own JSON does not carry it. */
  connectorId: string
  /** Absolute path of the connector binary; null until configured. */
  connectorPath: string | null
  folderRule: IntakeFolderRule
  undatedItem: IntakeUndatedItemPolicy
}
