import { i18n, translate } from '@/i18n/i18n'
import type {
  WorkRoomSendError,
  WorkRoomSendMode,
  WorkRoomSendRecord,
  WorkRoomSendReviewReason,
  WorkRoomSendState
} from '../../../../shared/work-room-send-types'
import type { WorkLinkedSourceKind } from '../../../../shared/work-linked-sources'
import type { WorkRoomFailure } from '../../../../shared/work-room-types'

export function sendStateLabel(state: WorkRoomSendState): string {
  switch (state) {
    case 'pending-review':
      return translate('auto.components.intake.roomSends.statePending', 'Waiting for review')
    case 'sending':
      return translate('auto.components.intake.roomSends.stateSending', 'Sending')
    case 'sent':
      return translate('auto.components.intake.roomSends.stateSent', 'Sent')
    case 'failed':
      return translate('auto.components.intake.roomSends.stateFailed', 'Not sent')
    case 'unknown':
      return translate('auto.components.intake.roomSends.stateUnknown', 'Check the messenger')
    case 'discarded':
      return translate('auto.components.intake.roomSends.stateDiscarded', 'Discarded')
  }
}

export function sendModeLabel(mode: WorkRoomSendMode): string {
  return mode === 'direct'
    ? translate('auto.components.intake.roomSends.modeDirect', 'Direct')
    : translate('auto.components.intake.roomSends.modeReview', 'Reviewed')
}

export function reviewReasonText(reason: WorkRoomSendReviewReason | null): string | null {
  switch (reason) {
    case 'requested':
      return translate(
        'auto.components.intake.roomSends.reasonRequested',
        'The PM asked for your review.'
      )
    case 'direct-send-off':
      return translate(
        'auto.components.intake.roomSends.reasonDirectSendOff',
        'The PM tried to send directly, but direct sending is off for this room.'
      )
    case null:
      return null
  }
}

export function unknownOutcomeText(): string {
  return translate(
    'auto.components.intake.roomSends.unknownOutcome',
    'Could not confirm whether the message was sent. Check the messenger before sending anything again.'
  )
}

function formatCharCount(value: number): string {
  return new Intl.NumberFormat(i18n.language).format(value)
}

/** Shown under a draft's body while it is longer than the limit, before the user presses Send. */
export function overLimitText(length: number, limit: number): string {
  return translate(
    'auto.components.intake.WorkRoomDraftCard.overLimit',
    '{{length}} / {{limit}} characters, over the limit',
    { length: formatCharCount(length), limit: formatCharCount(limit) }
  )
}

/** Why sending or discarding a draft was refused; the draft still waits unless it was decided elsewhere. */
export function describeSendRefusal(
  failure: Pick<WorkRoomFailure, 'reason' | 'errorKind' | 'message' | 'limit'>
): string {
  switch (failure.reason) {
    case 'too-long':
      return failure.limit
        ? translate(
            'auto.components.intake.roomSends.refusedTooLongLimit',
            'The message is over the limit of {{limit}} characters. Shorten it and send again.',
            { limit: formatCharCount(failure.limit) }
          )
        : translate(
            'auto.components.intake.roomSends.refusedTooLong',
            'The message is over the messenger limit. Shorten it and send again.'
          )
    case 'room-not-linked':
      return translate(
        'auto.components.intake.roomSends.refusedRoomNotLinked',
        'This room is no longer linked to the Work. Link it again to send, or discard the draft.'
      )
    case 'not-configured':
      return failure.errorKind === 'send-unavailable'
        ? translate(
            'auto.components.intake.roomSends.refusedSendUnavailable',
            'portal-connector-send was not found next to the connector. Check the connector in the integration hub.'
          )
        : translate(
            'auto.components.intake.roomSends.refusedNotConfigured',
            'No connector is set up. Set it up in the integration hub first.'
          )
    case 'auth-required':
      return translate(
        'auto.components.intake.roomSends.refusedAuthRequired',
        'The portal answered that the session is not valid. Check the session in the integration hub, then send again.'
      )
    case 'already-decided':
      return translate(
        'auto.components.intake.roomSends.refusedAlreadyDecided',
        'This draft was already sent or discarded.'
      )
    case 'not-found':
      return translate(
        'auto.components.intake.roomSends.refusedNotFound',
        'This draft or its Work no longer exists.'
      )
    case 'not-available':
      return translate(
        'auto.components.intake.roomSends.refusedNotAvailable',
        'Messages can be sent only from this desktop, not on a remote runtime.'
      )
    case 'failed':
    case 'busy':
    // Why: only room-attach answers too-large; a send never does.
    case 'too-large':
    case 'too-many-drafts':
    case 'limit-reached':
    case 'not-linkable':
    case 'ambiguous':
      return failure.errorKind === 'connector-mismatch'
        ? translate(
            'auto.components.intake.roomSends.refusedConnectorMismatch',
            'This room was linked through a different connector than the one set up now.'
          )
        : translate(
            'auto.components.intake.roomSends.refusedOther',
            'Could not send ({{kind}}). The draft is still waiting.',
            { kind: failure.errorKind }
          )
  }
}

/** Why a send that ran ended as failed or unknown; never a prompt to log in (contract §5-1). */
export function describeSendError(
  error: WorkRoomSendError,
  roomKind: WorkLinkedSourceKind
): string {
  switch (error.kind) {
    case 'too-long':
      return translate(
        'auto.components.intake.roomSends.errorTooLong',
        'The message was over the messenger limit.'
      )
    case 'auth-required':
      // Why (contract §5-1): the portal answers 401 for unknown paths too, and the group send path is unverified.
      return roomKind === 'group'
        ? translate(
            'auto.components.intake.roomSends.errorAuthRequiredGroup',
            'The portal answered auth-required. The group-room send path is not verified yet, so this may be a path problem rather than the session; if 1:1 sends or reading still work, the path is the likely cause. Check the session in the integration hub.'
          )
        : translate(
            'auto.components.intake.roomSends.errorAuthRequired',
            'The portal answered that the session is not valid (auth-required). Check the session in the integration hub.'
          )
    case 'network':
      return translate(
        'auto.components.intake.roomSends.errorNetwork',
        'No answer came back from the portal.'
      )
    case 'server':
      return translate(
        'auto.components.intake.roomSends.errorServer',
        'The portal answered with an error.'
      )
    case 'blocked':
      return translate(
        'auto.components.intake.roomSends.errorBlocked',
        'The portal firewall blocked the request.'
      )
    case 'timeout':
      return translate(
        'auto.components.intake.roomSends.errorTimeout',
        'The send took too long and was stopped.'
      )
    case 'interrupted':
      return translate(
        'auto.components.intake.roomSends.errorInterrupted',
        'Orca quit while the message was being sent.'
      )
    case 'room-not-linked':
      return translate(
        'auto.components.intake.roomSends.errorRoomNotLinked',
        'The room was unlinked before the message went out.'
      )
    default:
      return error.message
  }
}

/** The line the connector adds under every message; shown, never edited. */
export function aiMarkLine(sentText: string | null): string | null {
  const lines = (sentText ?? '').trimEnd().split(/\r?\n/)
  const last = lines.at(-1)?.trim() ?? ''
  return lines.length > 1 && last.length > 0 ? last : null
}

/** The body as it goes out (the user's edit first), without the AI mark. */
export function sendBody(send: Pick<WorkRoomSendRecord, 'editedText' | 'text'>): string {
  return send.editedText ?? send.text
}

export function sendPreview(send: Pick<WorkRoomSendRecord, 'editedText' | 'text'>): string {
  // Why: code points, so a cut never splits an emoji's surrogate pair.
  const chars = Array.from(sendBody(send).trim().replace(/\s+/g, ' '))
  return chars.length > 80 ? `${chars.slice(0, 80).join('')}…` : chars.join('')
}
