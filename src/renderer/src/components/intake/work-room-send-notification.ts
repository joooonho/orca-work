import { translate } from '@/i18n/i18n'
import type { WorkRoomSendNotification } from '../../../../shared/types'
import type { WorkRoomSendChangedEvent } from '../../../../shared/work-room-send-types'

export type WorkRoomSendNoticeKind = 'draft' | 'outcome'

/** A new draft (nothing goes out unless the user acts) or a send that failed or may not have arrived. */
export function workRoomSendNoticeKind(
  event: Pick<WorkRoomSendChangedEvent, 'previousState' | 'send'>
): WorkRoomSendNoticeKind | null {
  if (event.previousState === null && event.send.state === 'pending-review') {
    return 'draft'
  }
  if (
    (event.send.state === 'failed' || event.send.state === 'unknown') &&
    event.previousState !== event.send.state
  ) {
    return 'outcome'
  }
  return null
}

export function buildWorkRoomSendNotification(
  event: WorkRoomSendChangedEvent,
  workName: string
): WorkRoomSendNotification | null {
  const kind = workRoomSendNoticeKind(event)
  if (!kind) {
    return null
  }
  const room = event.send.room.label || event.send.room.ref
  const work = workName || event.groupId
  const dedupeKey = `work-room-send:${event.groupId}:${kind}`
  if (kind === 'draft') {
    return {
      title: translate(
        'auto.components.intake.roomSendNotice.draftTitle',
        'Draft to review: {{work}}',
        { work }
      ),
      body: translate(
        'auto.components.intake.roomSendNotice.draftBody',
        'A message for {{room}} is waiting for you in Messages to send.',
        { room }
      ),
      open: { view: 'drafts' },
      dedupeKey
    }
  }
  return {
    title:
      event.send.state === 'unknown'
        ? translate(
            'auto.components.intake.roomSendNotice.unknownTitle',
            'Check the messenger: {{work}}',
            { work }
          )
        : translate(
            'auto.components.intake.roomSendNotice.failedTitle',
            'Message not sent: {{work}}',
            { work }
          ),
    body:
      event.send.state === 'unknown'
        ? translate(
            'auto.components.intake.roomSendNotice.unknownBody',
            'Could not confirm whether the message reached {{room}}. Check the messenger before sending again.',
            { room }
          )
        : translate(
            'auto.components.intake.roomSendNotice.failedBody',
            'Nothing went out to {{room}}.',
            { room }
          ),
    open: { view: 'history', groupId: event.groupId },
    dedupeKey
  }
}
