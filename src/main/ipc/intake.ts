import { ipcMain } from 'electron'
import type { z } from 'zod'
import type { IntakeRevertOutcome, IntakeStatusView } from '../../shared/intake-hub-types'
import type { WorkRoomLoadStart, WorkRoomResult } from '../../shared/work-room-types'
import { INTAKE_ROUND_CONNECTOR_WAIT_MS } from '../../shared/intake-timeouts'
import type { IntakeService } from '../intake/intake-service'
import { IntakeRevertNeedsConfirmationError } from '../intake/intake-revert'
import type { Store } from '../persistence'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import {
  IntakeAcceptArgs,
  IntakeCandidateArgs,
  IntakeConversationArgs,
  IntakeListArgs,
  IntakeLoginArgs,
  IntakePreviewFolderArgs,
  IntakeReadArgs,
  IntakeRevertArgs,
  IntakeRoundArgs,
  IntakeRoundsArgs,
  IntakeRunNowArgs,
  IntakeStatusArgs
} from '../runtime/rpc/methods/intake-schemas'
import { WorkRoomLoadArgs } from '../runtime/rpc/methods/work-room-schemas'
import { WORK_ROOMS_NOT_AVAILABLE } from '../runtime/rpc/methods/work-rooms'

// Why: a person waits in the hub, so a call may queue behind another hub command, never a round.
const HUB_CONNECTOR_CALL = { waitMs: INTAKE_ROUND_CONNECTOR_WAIT_MS }

const CHANNELS = [
  'intake:status',
  'intake:settings',
  'intake:rounds',
  'intake:round',
  'intake:list',
  'intake:runNow',
  'intake:accept',
  'intake:dismiss',
  'intake:revert',
  'intake:detach',
  'intake:sources',
  'intake:allSources',
  'intake:read',
  'intake:login',
  'intake:createFromConversation',
  'intake:previewFolder',
  'intake:workRoomLoad'
] as const

// Why: only the error code crosses the boundary; a zod message could quote the input, and one input is a password.
function parse<T>(schema: z.ZodType<T>, value: unknown, errorCode: string): T {
  const result = schema.safeParse(value)
  if (result.success) {
    return result.data
  }
  throw new Error(errorCode)
}

/** The hub's view of intake; the CLI reaches the same service through the runtime RPC. */
export function registerIntakeHandlers(store: Store, runtime: OrcaRuntimeService): void {
  for (const channel of CHANNELS) {
    ipcMain.removeHandler(channel)
  }

  // Why (22 §4-3): a focused remote runtime shows that host's Works, and the connector's keychain is local.
  const available = (): IntakeService | null =>
    store.getSettings().activeRuntimeEnvironmentId?.trim() ? null : runtime.getIntakeService()
  const intake = (): IntakeService => {
    const service = available()
    if (!service) {
      throw new Error(
        'intake_unavailable: intake runs only against this desktop, not a remote runtime'
      )
    }
    return service
  }

  ipcMain.handle('intake:status', async (_event, raw: unknown): Promise<IntakeStatusView> => {
    const args = parse(IntakeStatusArgs, raw, 'invalid_intake_status_args')
    const service = available()
    return service
      ? service.status({ probe: args?.probe ?? false, waitMs: HUB_CONNECTOR_CALL.waitMs })
      : { available: false, reason: 'remote-runtime' }
  })
  ipcMain.handle('intake:settings', () => intake().getSettings())
  ipcMain.handle('intake:rounds', (_event, raw: unknown) => {
    const args = parse(IntakeRoundsArgs, raw, 'invalid_intake_rounds_args')
    const service = intake()
    return { rounds: service.listRounds(args?.limit), running: service.getRunningRound() }
  })
  ipcMain.handle('intake:round', (_event, raw: unknown) =>
    intake().getRound(parse(IntakeRoundArgs, raw, 'invalid_intake_round_args').roundId)
  )
  ipcMain.handle('intake:list', (_event, raw: unknown) =>
    intake().listCandidates(parse(IntakeListArgs, raw, 'invalid_intake_list_args') ?? {})
  )
  ipcMain.handle('intake:runNow', (_event, raw: unknown) =>
    intake().runNow(parse(IntakeRunNowArgs, raw, 'invalid_intake_run_now_args') ?? {})
  )
  ipcMain.handle('intake:accept', (_event, raw: unknown) =>
    intake().accept(parse(IntakeAcceptArgs, raw, 'invalid_intake_accept_args'))
  )
  ipcMain.handle('intake:dismiss', (_event, raw: unknown) =>
    intake().dismiss(parse(IntakeCandidateArgs, raw, 'invalid_intake_dismiss_args').candidateId)
  )
  ipcMain.handle('intake:revert', async (_event, raw: unknown): Promise<IntakeRevertOutcome> => {
    const args = parse(IntakeRevertArgs, raw, 'invalid_intake_revert_args')
    const service = intake()
    if (args.roundId) {
      return { ok: true, round: await service.revertRound(args.roundId, args.force) }
    }
    try {
      return {
        ok: true,
        candidate: await service.revert({ candidateId: args.candidateId!, force: args.force })
      }
    } catch (error) {
      if (error instanceof IntakeRevertNeedsConfirmationError) {
        return { ok: false, needsConfirmation: error.reasons, message: error.message }
      }
      throw error
    }
  })
  ipcMain.handle('intake:detach', (_event, raw: unknown) =>
    intake().detach(parse(IntakeCandidateArgs, raw, 'invalid_intake_detach_args').candidateId)
  )
  ipcMain.handle('intake:sources', () => intake().sources(HUB_CONNECTOR_CALL))
  // Why (43): only the Work picker's explicit [Search all rooms] asks; the hub's refresh never does.
  ipcMain.handle('intake:allSources', () => intake().allSources(HUB_CONNECTOR_CALL))
  ipcMain.handle('intake:read', (_event, raw: unknown) =>
    intake().read(
      parse(IntakeReadArgs, raw, 'invalid_intake_read_args').roomRef,
      HUB_CONNECTOR_CALL
    )
  )
  ipcMain.handle('intake:login', (_event, raw: unknown) =>
    intake().login(parse(IntakeLoginArgs, raw, 'invalid_intake_login_args'), HUB_CONNECTOR_CALL)
  )
  ipcMain.handle('intake:createFromConversation', (_event, raw: unknown) =>
    intake().createFromConversation(
      parse(IntakeConversationArgs, raw, 'invalid_intake_conversation_args')
    )
  )
  ipcMain.handle('intake:previewFolder', (_event, raw: unknown) =>
    intake().previewFolder(parse(IntakePreviewFolderArgs, raw, 'invalid_intake_preview_args'))
  )
  // Why: answered, never thrown, so a fire-and-forget prefetch from a remote Work is a no-op.
  ipcMain.handle(
    'intake:workRoomLoad',
    (_event, raw: unknown): WorkRoomResult<WorkRoomLoadStart> => {
      const args = parse(WorkRoomLoadArgs, raw, 'invalid_intake_work_room_load_args')
      return available()?.workRooms.load(args) ?? WORK_ROOMS_NOT_AVAILABLE
    }
  )
}
