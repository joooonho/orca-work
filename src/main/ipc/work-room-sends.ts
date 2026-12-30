import { ipcMain } from 'electron'
import type { z } from 'zod'
import { WORK_ROOM_SENDS_KEPT_PER_WORK } from '../../shared/work-room-send-types'
import type { IntakeService } from '../intake/intake-service'
import { createIntakeWorkspaceOps } from '../intake/intake-runtime-ops'
import type { Store } from '../persistence'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import {
  WorkRoomDirectSendArgs,
  WorkRoomSendApproveArgs,
  WorkRoomSendDiscardArgs,
  WorkRoomSendListArgs
} from '../runtime/rpc/methods/work-room-schemas'
import { WORK_ROOM_SENDS_NOT_AVAILABLE } from '../runtime/rpc/methods/work-room-sends'
import { setWorkRoomDirectSend } from '../work-rooms/work-room-direct-send'

const CHANNELS = [
  'workRoomSends:list',
  'workRoomSends:listPending',
  'workRoomSends:approve',
  'workRoomSends:discard',
  'workRoomSends:setDirectSend'
] as const

function parse<T>(schema: z.ZodType<T>, value: unknown, errorCode: string): T {
  const result = schema.safeParse(value)
  if (result.success) {
    return result.data
  }
  throw new Error(errorCode)
}

/**
 * The user's side of messenger sends. These stay off the runtime RPC on purpose:
 * a PM able to send its own draft or turn on direct sending would bypass review.
 */
export function registerWorkRoomSendHandlers(store: Store, runtime: OrcaRuntimeService): void {
  for (const channel of CHANNELS) {
    ipcMain.removeHandler(channel)
  }

  // Why (22 §4-3): a focused remote runtime shows that host's Works, and the connector's session is local.
  const available = (): IntakeService | null =>
    store.getSettings().activeRuntimeEnvironmentId?.trim() ? null : runtime.getIntakeService()

  ipcMain.handle('workRoomSends:list', (_event, raw: unknown) => {
    const { groupId } = parse(WorkRoomSendListArgs, raw, 'invalid_work_room_send_list_args')
    return (
      available()?.workRoomSends.list({ groupId, limit: WORK_ROOM_SENDS_KEPT_PER_WORK }) ??
      WORK_ROOM_SENDS_NOT_AVAILABLE
    )
  })
  ipcMain.handle(
    'workRoomSends:listPending',
    () => available()?.workRoomSends.listPending() ?? WORK_ROOM_SENDS_NOT_AVAILABLE
  )
  ipcMain.handle('workRoomSends:approve', async (_event, raw: unknown) => {
    const args = parse(WorkRoomSendApproveArgs, raw, 'invalid_work_room_send_approve_args')
    return (await available()?.workRoomSends.approve(args)) ?? WORK_ROOM_SENDS_NOT_AVAILABLE
  })
  ipcMain.handle('workRoomSends:discard', (_event, raw: unknown) => {
    const { sendId } = parse(WorkRoomSendDiscardArgs, raw, 'invalid_work_room_send_discard_args')
    return available()?.workRoomSends.discard(sendId) ?? WORK_ROOM_SENDS_NOT_AVAILABLE
  })
  ipcMain.handle('workRoomSends:setDirectSend', async (_event, raw: unknown) => {
    const args = parse(WorkRoomDirectSendArgs, raw, 'invalid_work_room_direct_send_args')
    return available()
      ? setWorkRoomDirectSend({ store, ops: createIntakeWorkspaceOps(runtime, store) }, args)
      : WORK_ROOM_SENDS_NOT_AVAILABLE
  })
}
