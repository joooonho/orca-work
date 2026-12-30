import { translate } from '@/i18n/i18n'
import type {
  IntakeRevertConfirmationReason,
  IntakeRoomJudgement
} from '../../../../shared/intake-hub-types'
import type {
  IntakeCandidateKind,
  IntakeExcludedReason,
  IntakeReviewReason,
  IntakeRoomKind,
  IntakeRoundOutcome,
  IntakeRoundSource
} from '../../../../shared/intake-types'

/** The first line of a pending candidate: why it waits for a person (22 §4-6). */
export function reviewReasonLabel(reason: IntakeReviewReason): string {
  switch (reason) {
    case 'duplicate':
      return translate('auto.components.intake.judgement.reviewDuplicate', 'Possible duplicate')
    case 'group-room':
      return translate('auto.components.intake.judgement.reviewGroupRoom', 'Group room')
    case 'mailbox':
      return translate(
        'auto.components.intake.judgement.reviewMailbox',
        'Mail is reviewed by default'
      )
    case 'ungrounded-date':
      return translate(
        'auto.components.intake.judgement.reviewUngroundedDate',
        'Date not found in the message'
      )
    case 'low-confidence':
      return translate('auto.components.intake.judgement.reviewLowConfidence', 'Low confidence')
  }
}

export function excludedReasonLabel(reason: IntakeExcludedReason): string {
  switch (reason) {
    case 'ack-only':
      return translate('auto.components.intake.judgement.excludedAckOnly', 'Acknowledgement only')
    case 'not-for-me':
      return translate('auto.components.intake.judgement.excludedNotForMe', 'Not a request to me')
    case 'no-candidate':
      return translate('auto.components.intake.judgement.excludedNoCandidate', 'Nothing to do')
    case 'no-evidence':
      return translate('auto.components.intake.judgement.excludedNoEvidence', 'No evidence')
    case 'excluded-room':
      return translate('auto.components.intake.judgement.excludedRoom', 'Excluded room')
    case 'dismissed-before':
      return translate(
        'auto.components.intake.judgement.excludedDismissedBefore',
        'Dismissed before'
      )
    case 'undated-item':
      return translate(
        'auto.components.intake.judgement.excludedUndatedItem',
        'Item without a date'
      )
  }
}

export function roomKindLabel(kind: IntakeRoomKind): string {
  switch (kind) {
    case 'direct':
      return translate('auto.components.intake.judgement.roomDirect', '1:1')
    case 'group':
      return translate('auto.components.intake.judgement.roomGroup', 'Group')
    case 'notice':
      return translate('auto.components.intake.judgement.roomNotice', 'Notice')
    case 'mailbox':
      return translate('auto.components.intake.judgement.roomMailbox', 'Mail')
  }
}

export function candidateKindLabel(kind: IntakeCandidateKind): string {
  switch (kind) {
    case 'work':
      return translate('auto.components.intake.judgement.kindWork', 'New Work')
    case 'item':
      return translate('auto.components.intake.judgement.kindItem', 'Schedule item')
    case 'none':
      return translate('auto.components.intake.judgement.kindNone', 'No candidate')
  }
}

export type JudgementTone = 'pending' | 'registered' | 'excluded' | 'reverted'

/** The badge a new-messages row carries: what the room's newest judgement became. */
export function judgementBadge(judgement: IntakeRoomJudgement): {
  tone: JudgementTone
  label: string
} {
  switch (judgement.state) {
    case 'pending':
      return {
        tone: 'pending',
        label: translate('auto.components.intake.judgement.statePending', 'Candidate')
      }
    case 'registered':
    case 'attached':
      return {
        tone: 'registered',
        label: translate('auto.components.intake.judgement.stateRegistered', 'Registered')
      }
    case 'excluded':
      return {
        tone: 'excluded',
        label: judgement.excludedReason
          ? translate(
              'auto.components.intake.judgement.stateExcludedWith',
              'Excluded · {{reason}}',
              {
                reason: excludedReasonLabel(judgement.excludedReason)
              }
            )
          : translate('auto.components.intake.judgement.stateExcluded', 'Excluded')
      }
    case 'dismissed':
      return {
        tone: 'excluded',
        label: translate('auto.components.intake.judgement.stateDismissed', 'Dismissed')
      }
    case 'reverted':
      return {
        tone: 'reverted',
        label: translate('auto.components.intake.judgement.stateReverted', 'Reverted')
      }
  }
}

export function roundOutcomeLabel(outcome: IntakeRoundOutcome): string {
  switch (outcome) {
    case 'ok':
      return translate('auto.components.intake.judgement.outcomeOk', 'OK')
    case 'partial':
      return translate('auto.components.intake.judgement.outcomePartial', 'Partly failed')
    case 'auth-required':
      return translate('auto.components.intake.judgement.outcomeAuthRequired', 'Login required')
    case 'failed':
      return translate('auto.components.intake.judgement.outcomeFailed', 'Failed')
    case 'nothing-new':
      return translate('auto.components.intake.judgement.outcomeNothingNew', 'Nothing new')
  }
}

/** Null for a round that read both sources, which needs no label. */
export function roundScopeLabel(source: IntakeRoundSource | undefined): string | null {
  switch (source) {
    case 'messenger':
      return translate('auto.components.intake.judgement.scopeMessenger', 'Messenger only')
    case 'mail':
      return translate('auto.components.intake.judgement.scopeMail', 'Mail only')
    case undefined:
      return null
  }
}

export function revertConfirmationReasonLabel(reason: IntakeRevertConfirmationReason): string {
  switch (reason) {
    case 'work-not-pending':
      return translate(
        'auto.components.intake.judgement.confirmWorkNotPending',
        'The Work is no longer pending; someone changed its status.'
      )
    case 'projects-attached':
      return translate(
        'auto.components.intake.judgement.confirmProjectsAttached',
        'Projects are attached to the Work.'
      )
    case 'terminals-open':
      return translate(
        'auto.components.intake.judgement.confirmTerminalsOpen',
        'A terminal is open in the Work’s document folder.'
      )
  }
}
