import type {
  WorkRoomGrantChange,
  WorkRoomGrantsView,
  WorkRoomRevokeView
} from '../../shared/work-room-grant-views'
import type { WorkRoomResult } from '../../shared/work-room-types'
import type { CommandHandler } from '../dispatch'
import { getOptionalStringFlag, getRequiredStringFlag } from '../flags'
import { printResult } from '../format'
import { callerPaneKeyParam } from '../work-room-caller'
import { formatWorkRoomFailure } from '../work-room-format'
import { grantLevelOf, grantModeOf, parseGrantUntil } from '../work-room-grant-args'
import {
  formatWorkRoomGranted,
  formatWorkRoomGrants,
  formatWorkRoomRevoked
} from '../work-room-grant-format'
import { resolveWorkGroupId } from './work-group-resolution'

function markFailure(result: { ok: boolean }): void {
  if (!result.ok) {
    process.exitCode = 1
  }
}

export const WORK_ROOM_GRANT_HANDLERS: Record<string, CommandHandler> = {
  'work room-grant': async ({ flags, client, cwd, json }) => {
    const mode = grantModeOf(flags)
    const room = getOptionalStringFlag(flags, 'room')
    const terminal = getOptionalStringFlag(flags, 'terminal')
    const context = { group: getOptionalStringFlag(flags, 'group') }
    if (mode === 'list') {
      const groupId = await resolveWorkGroupId(flags, cwd, client)
      const response = await client.call<WorkRoomResult<WorkRoomGrantsView>>('work.roomGrants', {
        groupId,
        ...(room ? { room } : {})
      })
      markFailure(response.result)
      printResult(response, json, (value) =>
        value.ok ? formatWorkRoomGrants(value) : formatWorkRoomFailure(value)
      )
      return
    }
    const roomRef = getRequiredStringFlag(flags, 'room')
    if (mode === 'revoke') {
      const groupId = await resolveWorkGroupId(flags, cwd, client)
      const response = await client.call<WorkRoomResult<WorkRoomRevokeView>>('work.roomRevoke', {
        groupId,
        room: roomRef,
        ...(terminal ? { terminal } : {}),
        ...(await callerPaneKeyParam(client))
      })
      markFailure(response.result)
      printResult(response, json, (value) =>
        value.ok ? formatWorkRoomRevoked(value) : formatWorkRoomFailure(value)
      )
      return
    }
    const level = grantLevelOf(flags.get('level'))
    const until = flags.has('until') ? parseGrantUntil(flags.get('until')) : undefined
    const purpose = getOptionalStringFlag(flags, 'purpose')
    const groupId = await resolveWorkGroupId(flags, cwd, client)
    const response = await client.call<WorkRoomResult<WorkRoomGrantChange>>('work.roomGrant', {
      groupId,
      room: roomRef,
      level,
      ...(terminal ? { terminal } : {}),
      ...(until !== undefined ? { until } : {}),
      ...(purpose ? { purpose } : {}),
      ...(await callerPaneKeyParam(client))
    })
    markFailure(response.result)
    printResult(response, json, (value) =>
      value.ok ? formatWorkRoomGranted(value, context) : formatWorkRoomFailure(value)
    )
  }
}
