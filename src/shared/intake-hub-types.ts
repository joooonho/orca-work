/** What the hub and the review screens receive from the main process. */
import type {
  IntakeCandidate,
  IntakeCandidateKind,
  IntakeCandidateState,
  IntakeExcludedReason,
  IntakeReviewReason,
  IntakeRoomKind,
  IntakeRound,
  IntakeRunningRound,
  IntakeSettings
} from './intake-types'
import type { ProjectGroup, ScheduleItem } from './types'

export type IntakeSessionState = 'authenticated' | 'loggedout' | 'unknown'

/** The last thing Orca learned about the portal session, without asking the connector again. */
export type IntakeSessionSnapshot = {
  state: IntakeSessionState
  /** Login id, not a display name; null when the connector did not say. */
  account: string | null
  checkedAt: number
  /** Why the state is not authenticated, e.g. busy, timeout, blocked, auth-required. */
  errorKind?: string
  learnedFrom: 'probe' | 'login' | 'round' | 'sources' | 'read'
}

/** busy = an intake round or another connector command holds the connector; nothing was asked of the portal. */
export const INTAKE_CONNECTOR_FAILURE_REASONS = [
  'busy',
  'auth-required',
  'not-configured',
  'failed'
] as const
export type IntakeConnectorFailureReason = (typeof INTAKE_CONNECTOR_FAILURE_REASONS)[number]

export type IntakeConnectorCallFailure = {
  ok: false
  reason: IntakeConnectorFailureReason
  /** The connector's or Orca's own kind: busy, round-running, network, blocked, not-found, timeout, … */
  errorKind: string
  message: string
  exitCode: number | null
}

export type IntakeConnectorCallResult<T> = ({ ok: true } & T) | IntakeConnectorCallFailure

/** `sources --all` from a portal-connector older than the flag; the default room list still works. */
export const INTAKE_ALL_SOURCES_UNSUPPORTED_ERROR_KIND = 'all-sources-unsupported'

/** The newest stored judgement from one room, for the hub's new-messages list. */
export type IntakeRoomJudgement = {
  candidateId: string
  state: IntakeCandidateState
  kind: IntakeCandidateKind
  title: string
  reviewReasons: IntakeReviewReason[]
  excludedReason?: IntakeExcludedReason
  sender: string
  at?: string
  excerpt: string
  updatedAt: number
}

export type IntakeRoomJudgementCounts = { pending: number; registered: number; excluded: number }

export type IntakeSourceView = {
  ref: string
  label: string
  kind: IntakeRoomKind
  source: string
  hasNew: boolean
  /** Messenger rooms only: the room's last messageId. */
  lastRef?: string | null
  /** Messenger rooms only: the connector's key (`buddy:<n>`, `room:<n>`) a Work links; Orca never parses it. */
  fetchKey?: string | null
  /** Mailbox only. */
  newCount?: number
  unseen?: number | null
  total?: number | null
  latest: IntakeRoomJudgement | null
  counts: IntakeRoomJudgementCounts
}

export type IntakeSourcesView = {
  sources: IntakeSourceView[]
  /** Exit 20: the mailbox could not be read; the rooms still are listed. */
  errors: { source: string; kind: string; message: string }[]
  /** `sources --all` only: false when the connector stopped at its page limit before the last room. */
  complete?: boolean
}

export type IntakeReadBundle = {
  sender: string
  at: string | null
  /** messageIds, parallel to `texts`. */
  refs: string[]
  texts: string[]
}

export type IntakeReadMail = {
  ref: string
  sender: string
  subject: string
  at: string | null
  preview: string | null
}

/** One room as the connector read it after its watermark; reading never advances the watermark. */
export type IntakeReadView = {
  room: { ref: string; label: string; kind: IntakeRoomKind; source: string }
  since: string | null
  bundles: IntakeReadBundle[]
  mails: IntakeReadMail[]
  readAt: number
}

export type IntakeLoginView = {
  state: 'authenticated'
  account: string
  credentialSaved: boolean
}

/** The four review tabs; every judgement sits in exactly one of them (22 §3-2). */
export const INTAKE_CANDIDATE_TABS = {
  pending: ['pending'],
  registered: ['registered', 'attached'],
  excluded: ['excluded', 'dismissed'],
  reverted: ['reverted']
} as const satisfies Record<string, readonly IntakeCandidateState[]>
export type IntakeCandidateTab = keyof typeof INTAKE_CANDIDATE_TABS

export type IntakeChangedEvent = {
  reason: 'round-started' | 'round-finished' | 'candidates-changed' | 'session-changed'
  pendingCount: number
  runningRound: IntakeRunningRound | null
  /** Set when a round finished. */
  round?: IntakeRound
}

export type IntakeConversationCandidateResult = {
  candidate: IntakeCandidate
  /** False when a pending candidate from the same messages already existed and is returned as is. */
  created: boolean
}

export type IntakeFolderPreview =
  | {
      ok: true
      baseFolder: string
      /** Relative segments under the base, the last one being the Work folder name. */
      segments: string[]
      folderPath: string
      /** True when " (n)" was added because the plain name is taken. */
      renamed: boolean
    }
  | { ok: false; reason: 'folder-rule-missing' }

/** The connector's `status` answer as the CLI and the hub read it; failures keep the connector's kind. */
export type IntakeConnectorStatusOutcome =
  | {
      ok: true
      exitCode: number
      value: {
        state: IntakeSessionState
        account?: string | null
        sessionRestored?: boolean
        /** Per source: `{source, newCount?, unit?, enabled?, error?}` as the connector sent it. */
        sources: Record<string, unknown>[]
        error?: { kind: string; message: string }
      }
    }
  | { ok: false; exitCode: number | null; exitClass: string; errorKind: string; message: string }

export type IntakeStatusProbe = 'ran' | 'skipped-round-running' | 'not-requested' | 'not-configured'

export type IntakeAvailableStatus = {
  available: true
  settings: IntakeSettings
  runningRound: IntakeRunningRound | null
  lastRound: IntakeRound | null
  counts: Record<IntakeCandidateState, number>
  tabCounts: Record<IntakeCandidateTab, number>
  /** Whether the connector was asked for its session; `connector` is null unless it ran. */
  probe: IntakeStatusProbe
  connector: IntakeConnectorStatusOutcome | null
  session: IntakeSessionSnapshot | null
}

/** Unavailable on a remote runtime: the connector's credentials live in this desktop's keychain. */
export type IntakeStatusView =
  | IntakeAvailableStatus
  | { available: false; reason: 'remote-runtime' }

/** Why a revert waits for a person: it would delete a Work someone already acted on (22 §4-8, N10). */
export const INTAKE_REVERT_CONFIRMATION_REASONS = [
  'work-not-pending',
  'projects-attached',
  'terminals-open'
] as const
export type IntakeRevertConfirmationReason = (typeof INTAKE_REVERT_CONFIRMATION_REASONS)[number]

export type IntakeAcceptRequest = {
  candidateId: string
  as?: 'work' | 'item' | 'attach'
  /** Attach target, or the Work an item is filed under. */
  workId?: string
  title?: string
  /** A Work's due date or an item's date; null drops the date the connector found. */
  date?: string | null
  time?: string
}

export type IntakeAcceptResult = {
  candidate: IntakeCandidate
  work?: ProjectGroup
  item?: ScheduleItem
  folderPath?: string
  writtenFiles: string[]
}

export type IntakeRevertResult = {
  candidate: IntakeCandidate
  deletedFiles: string[]
  /** Files intake wrote that someone changed after the accept (the PM guide); they stay. */
  keptEditedFiles?: string[]
  /** The Work's folder, when something other than intake's files kept it alive. */
  keptFolder?: string
  /** Candidates whose originals lived on the deleted Work; they go back to review. */
  returnedToReview: string[]
}

export type IntakeRoundRevertResult = {
  reverted: IntakeRevertResult[]
  failed: {
    candidateId: string
    message: string
    /** Set when the candidate waits for a person to confirm, not when the revert broke. */
    needsConfirmation?: IntakeRevertConfirmationReason[]
  }[]
}

/** The hub's revert answer: a Work someone already acted on comes back as reasons, not an error. */
export type IntakeRevertOutcome =
  | ({ ok: true } & ({ candidate: IntakeRevertResult } | { round: IntakeRoundRevertResult }))
  | { ok: false; needsConfirmation: IntakeRevertConfirmationReason[]; message: string }
