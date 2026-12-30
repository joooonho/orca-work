import type { WorkRoomConfigView } from '../../shared/work-room-config'
import type { WorkRoomFailure, WorkRoomResult, WorkRoomsView } from '../../shared/work-room-types'
import type { CommandHandler } from '../dispatch'
import { getOptionalStringFlag, getRequiredStringFlag } from '../flags'
import { printResult } from '../format'
import { parseWorkRoomConfigFlags } from '../work-room-config-args'
import {
  formatWorkRoomConfig,
  formatWorkRoomSettings,
  type WorkRoomSettingsView
} from '../work-room-config-format'
import { formatWorkRoomFailure } from '../work-room-format'
import { resolveWorkGroupId } from './work-group-resolution'

/** Without options: the room's settings out of `work.rooms`, so a plain look never writes. */
function settingsOf(
  result: WorkRoomResult<WorkRoomsView>,
  ref: string
): WorkRoomResult<WorkRoomSettingsView> {
  if (!result.ok) {
    return result
  }
  const room = result.rooms.find((entry) => entry.ref === ref)
  if (!room) {
    const linked = result.rooms.map((entry) => entry.ref).join(', ')
    const failure: WorkRoomFailure = {
      ok: false,
      reason: 'room-not-linked',
      errorKind: 'room-not-linked',
      message: `Room ${ref} is not linked to Work "${result.group.name}"${linked ? `. Linked rooms: ${linked}` : ''}.`
    }
    return failure
  }
  const { ref: roomRef, label, kind, allowDirectSend, notify, notifyKeywords } = room
  return {
    ok: true,
    group: result.group,
    room: { ref: roomRef, label, kind, allowDirectSend, notify, notifyKeywords }
  }
}

export const WORK_ROOM_CONFIG_HANDLERS: Record<string, CommandHandler> = {
  'work room-config': async ({ flags, client, cwd, json }) => {
    const room = getRequiredStringFlag(flags, 'room')
    const change = parseWorkRoomConfigFlags(flags)
    const groupId = await resolveWorkGroupId(flags, cwd, client)
    const context = { group: getOptionalStringFlag(flags, 'group') }
    if (Object.keys(change).length === 0) {
      const response = await client.call<WorkRoomResult<WorkRoomsView>>('work.rooms', { groupId })
      const result = settingsOf(response.result, room)
      if (!result.ok) {
        process.exitCode = 1
      }
      printResult({ ...response, result }, json, (value) =>
        value.ok ? formatWorkRoomSettings(value, context) : formatWorkRoomFailure(value)
      )
      return
    }
    const response = await client.call<WorkRoomResult<WorkRoomConfigView>>('work.roomConfig', {
      groupId,
      room,
      ...change
    })
    if (!response.result.ok) {
      process.exitCode = 1
    }
    printResult(response, json, (value) =>
      value.ok ? formatWorkRoomConfig(value) : formatWorkRoomFailure(value)
    )
  }
}
