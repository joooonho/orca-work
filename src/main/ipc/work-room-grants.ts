import { ipcMain } from 'electron'
import { z } from 'zod'
import type { WorkRoomGrantTerminalsView } from '../../shared/work-room-grant-preload-api'
import type { WorkRoomResult } from '../../shared/work-room-types'
import { folderWorkspaceKey } from '../../shared/workspace-scope'
import type { Store } from '../persistence'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { WORK_ROOMS_NOT_AVAILABLE } from '../runtime/rpc/methods/work-rooms'
import {
  WorkRoomGrantArgs,
  WorkRoomGrantsArgs,
  WorkRoomRevokeArgs
} from '../runtime/rpc/methods/work-room-schemas'
import type { WorkRoomGrantService } from '../work-rooms/work-room-grant-service'

const CHANNELS = [
  'workRoomGrants:list',
  'workRoomGrants:terminals',
  'workRoomGrants:grant',
  'workRoomGrants:revoke'
] as const

const ScreenGrantArgs = WorkRoomGrantArgs.pick({ groupId: true, room: true, level: true }).extend({
  terminal: z.string().min(1).max(256)
})
const ScreenRevokeArgs = WorkRoomRevokeArgs.pick({ groupId: true, room: true }).extend({
  grantId: z.string().min(1)
})

function parse<T>(schema: z.ZodType<T>, value: unknown, errorCode: string): T {
  const result = schema.safeParse(value)
  if (result.success) {
    return result.data
  }
  throw new Error(errorCode)
}

type TerminalRuntime = Pick<OrcaRuntimeService, 'listTerminals' | 'getAgentStatusForHandle'>

/** The terminals running in the Work's 문서함 and member worktrees, agents first. */
export async function listWorkGrantTerminals(
  store: Pick<Store, 'getFolderWorkspaces' | 'getAllWorktreeMeta'>,
  runtime: TerminalRuntime,
  groupId: string
): Promise<WorkRoomGrantTerminalsView> {
  const labels = new Map<string, string>()
  for (const folder of store.getFolderWorkspaces()) {
    if (folder.projectGroupId === groupId && !folder.isArchived) {
      labels.set(folderWorkspaceKey(folder.id), folder.name)
    }
  }
  for (const [worktreeId, meta] of Object.entries(store.getAllWorktreeMeta())) {
    if (meta.projectGroupId === groupId) {
      labels.set(worktreeId, meta.displayName || worktreeId)
    }
  }
  const { terminals } = await runtime.listTerminals()
  return {
    terminals: terminals
      .filter((terminal) => labels.has(terminal.worktreeId))
      .map((terminal) => ({
        handle: terminal.handle,
        title: terminal.title,
        workspaceLabel: labels.get(terminal.worktreeId) ?? terminal.worktreePath,
        agent: runtime.getAgentStatusForHandle(terminal.handle) !== null
      }))
      .toSorted((a, b) => Number(b.agent) - Number(a.agent))
  }
}

/**
 * The user's side of room grants: who hears about each linked room and who may
 * send to it. The user picks the terminal, so no caller pane key is involved.
 */
export function registerWorkRoomGrantHandlers(store: Store, runtime: OrcaRuntimeService): void {
  for (const channel of CHANNELS) {
    ipcMain.removeHandler(channel)
  }
  // Why (22 §4-3): a focused remote runtime shows that host's Works, and grants live in this desktop.
  const grants = (): WorkRoomGrantService | null =>
    store.getSettings().activeRuntimeEnvironmentId?.trim()
      ? null
      : (runtime.getIntakeService()?.workRoomGrants ?? null)

  ipcMain.handle('workRoomGrants:list', (_event, raw: unknown) => {
    const args = parse(WorkRoomGrantsArgs, raw, 'invalid_work_room_grants_args')
    return grants()?.list(args) ?? WORK_ROOMS_NOT_AVAILABLE
  })
  ipcMain.handle(
    'workRoomGrants:terminals',
    async (_event, raw: unknown): Promise<WorkRoomResult<WorkRoomGrantTerminalsView>> => {
      const { groupId } = parse(WorkRoomGrantsArgs, raw, 'invalid_work_room_grants_args')
      if (!grants()) {
        return WORK_ROOMS_NOT_AVAILABLE
      }
      return { ok: true, ...(await listWorkGrantTerminals(store, runtime, groupId)) }
    }
  )
  ipcMain.handle('workRoomGrants:grant', (_event, raw: unknown) => {
    const args = parse(ScreenGrantArgs, raw, 'invalid_work_room_grant_args')
    return grants()?.grant(args) ?? WORK_ROOMS_NOT_AVAILABLE
  })
  ipcMain.handle('workRoomGrants:revoke', (_event, raw: unknown) => {
    const args = parse(ScreenRevokeArgs, raw, 'invalid_work_room_revoke_args')
    return grants()?.revoke(args) ?? WORK_ROOMS_NOT_AVAILABLE
  })
}
