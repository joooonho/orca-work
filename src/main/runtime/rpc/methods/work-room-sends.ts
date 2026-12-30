import type { WorkRoomFailure } from '../../../../shared/work-room-types'
import type { WorkRoomSendService } from '../../../work-rooms/work-room-send-service'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { defineMethod, type RpcMethod } from '../core'
import { WorkRoomSendArgs, WorkRoomSendStatusArgs, WorkRoomSendsArgs } from './work-room-schemas'

// Why (22 §4-3): the connector's session lives on the desktop, so a remote runtime sends nothing.
export const WORK_ROOM_SENDS_NOT_AVAILABLE: WorkRoomFailure = {
  ok: false,
  reason: 'not-available',
  errorKind: 'remote-runtime',
  message: 'Messenger messages are sent only by the desktop app, not by a remote runtime.'
}

function withSends<T>(
  runtime: OrcaRuntimeService,
  call: (sends: WorkRoomSendService) => T
): T | WorkRoomFailure {
  const intake = runtime.getIntakeService()
  return intake ? call(intake.workRoomSends) : WORK_ROOM_SENDS_NOT_AVAILABLE
}

/**
 * What the PM may do with messenger sends (23 S2): send or queue a draft, and
 * read how its sends went. Sending or discarding a draft and changing a room's
 * direct sending are the user's alone, so they live only in the desktop IPC.
 */
export const WORK_ROOM_SEND_METHODS: RpcMethod[] = [
  defineMethod({
    name: 'work.roomSend',
    params: WorkRoomSendArgs,
    // Why: answers once the send is queued; the send itself may outlast the 30 s socket idle limit.
    handler: async (params, { runtime }) => withSends(runtime, (sends) => sends.send(params))
  }),
  defineMethod({
    name: 'work.roomSendStatus',
    params: WorkRoomSendStatusArgs,
    handler: (params, { runtime }) => withSends(runtime, (sends) => sends.status(params.sendId))
  }),
  defineMethod({
    name: 'work.roomSends',
    params: WorkRoomSendsArgs,
    handler: (params, { runtime }) => withSends(runtime, (sends) => sends.list(params))
  })
]
