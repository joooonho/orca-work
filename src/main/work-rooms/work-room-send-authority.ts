import type { WorkRoomSendMode, WorkRoomSendSender } from '../../shared/work-room-send-types'
import type { WorkRoomGrantService } from './work-room-grant-service'
import type { WorkRoomSendTarget } from './work-room-send-target'

export type WorkRoomSendRequest = {
  groupId: string
  room: string
  text: string
  review: boolean
  /** The asking terminal's `ORCA_PANE_KEY`; a screen send has none. */
  callerPaneKey?: string
}

export type SendGrants = Pick<WorkRoomGrantService, 'sendGrantFor' | 'callerTerminal'>

export type SendAuthority = {
  /** May go out without review, unless the caller asked for review. */
  direct: boolean
  /** The record's `sentBy` for the mode it ends up in; empty for a send not asked from a terminal. */
  sentBy: (mode: WorkRoomSendMode) => { sentBy?: WorkRoomSendSender }
}

/**
 * Whether a send may skip review (36): the room's own direct sending, or a
 * `send` grant held by the asking terminal itself. Decision 9 keeps both paths.
 */
export function sendAuthority(
  grants: SendGrants | undefined,
  target: Pick<WorkRoomSendTarget, 'group' | 'room'>,
  request: { callerPaneKey?: string }
): SendAuthority {
  const { callerPaneKey } = request
  const grant =
    grants?.sendGrantFor({
      groupId: target.group.id,
      connectorId: target.room.connectorId,
      room: target.room.ref,
      callerPaneKey
    }) ?? null
  const caller = callerPaneKey ? grants?.callerTerminal(callerPaneKey) : null
  return {
    direct: target.room.allowDirectSend || grant !== null,
    sentBy: (mode) =>
      callerPaneKey
        ? {
            sentBy: {
              paneKey: caller?.paneKey ?? callerPaneKey,
              handle: caller?.handle ?? null,
              grantId: mode === 'direct' && grant ? grant.id : null
            }
          }
        : {}
  }
}
