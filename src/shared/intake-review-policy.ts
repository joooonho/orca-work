import type {
  IntakeCandidate,
  IntakeExcludedReason,
  IntakeRegistrationLevel,
  IntakeReviewReason
} from './intake-types'

export type IntakeReviewSettings = {
  level: IntakeRegistrationLevel
  /** Rooms the user allowed to register without review, besides 1:1 chats. */
  autoRegisterRoomRefs: readonly string[]
  /** An undated item cannot become a ScheduleItem; review it (default) or drop it. */
  undatedItem: 'review' | 'exclude'
}

/** D2 (2026-09-30): the first two weeks run at 'confirm-all' to measure judgement quality. */
export const DEFAULT_INTAKE_REVIEW_SETTINGS: IntakeReviewSettings = {
  level: 'confirm-all',
  autoRegisterRoomRefs: [],
  undatedItem: 'review'
}

export type IntakeReviewInput = Pick<IntakeCandidate, 'kind' | 'due' | 'confidence'> & {
  origin: Pick<IntakeCandidate['origin'], 'roomKind' | 'roomRef'>
  /** Result of the title/date-time comparison (§4-5 layer 3). */
  isDuplicate: boolean
}

export type IntakeReviewDecision =
  | { action: 'register'; reviewReasons: IntakeReviewReason[] }
  | { action: 'review'; reviewReasons: IntakeReviewReason[] }
  | { action: 'exclude'; reviewReasons: IntakeReviewReason[]; excludedReason: IntakeExcludedReason }

function hasGroundedDate(candidate: Pick<IntakeCandidate, 'due'>): boolean {
  return Boolean(candidate.due?.date && candidate.due.phrase.trim())
}

/** The four §4-6 conditions in display order; each failed one becomes a review reason. */
export function getIntakeReviewReasons(
  candidate: IntakeReviewInput,
  settings: Pick<IntakeReviewSettings, 'autoRegisterRoomRefs'>
): IntakeReviewReason[] {
  const reasons: IntakeReviewReason[] = []
  if (candidate.isDuplicate) {
    reasons.push('duplicate')
  }
  const isAllowedRoom =
    candidate.origin.roomKind === 'direct' ||
    settings.autoRegisterRoomRefs.includes(candidate.origin.roomRef)
  if (!isAllowedRoom) {
    // Why: mail is judged from its subject and preview only, so it gets its own review reason.
    reasons.push(candidate.origin.roomKind === 'mailbox' ? 'mailbox' : 'group-room')
  }
  // Why: a Work may have no date at all, but a date it does have must come from the source text.
  const dateRequired = candidate.kind === 'item' || candidate.due !== undefined
  if (dateRequired && !hasGroundedDate(candidate)) {
    reasons.push('ungrounded-date')
  }
  if (candidate.confidence !== 'high') {
    reasons.push('low-confidence')
  }
  return reasons
}

export function decideIntakeReview(
  candidate: IntakeReviewInput,
  settings: IntakeReviewSettings
): IntakeReviewDecision {
  const reviewReasons = getIntakeReviewReasons(candidate, settings)
  if (candidate.kind === 'item' && !candidate.due?.date) {
    return settings.undatedItem === 'exclude'
      ? { action: 'exclude', reviewReasons, excludedReason: 'undated-item' }
      : { action: 'review', reviewReasons }
  }
  switch (settings.level) {
    case 'confirm-all':
      return { action: 'review', reviewReasons }
    case 'auto-confident':
      return { action: reviewReasons.length === 0 ? 'register' : 'review', reviewReasons }
    case 'auto-all':
      return { action: 'register', reviewReasons }
  }
}
