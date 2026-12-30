import type {
  WorkRoomAttachView,
  WorkRoomLoadJob,
  WorkRoomLoadStart,
  WorkRoomReadView,
  WorkRoomResult,
  WorkRoomSearchView,
  WorkRoomsView
} from '../../shared/work-room-types'
import {
  WORK_ROOM_LOAD_POLL_INTERVAL_MS,
  WORK_ROOM_LOAD_WAIT_DEFAULT_MS,
  WORK_ROOM_RPC_TIMEOUT_MS
} from '../../shared/work-room-timeouts'
import type { CommandHandler } from '../dispatch'
import {
  getOptionalNonNegativeIntegerFlag,
  getOptionalPositiveIntegerFlag,
  getOptionalStringFlag,
  getRequiredStringFlag
} from '../flags'
import { printResult } from '../format'
import { RuntimeClientError, type RuntimeClient, type RuntimeRpcSuccess } from '../runtime-client'
import {
  formatWorkRoomAttach,
  formatWorkRoomFailure,
  formatWorkRoomLoadJob,
  formatWorkRoomLoadStart,
  formatWorkRoomRead,
  formatWorkRoomSearch,
  formatWorkRooms,
  type WorkRoomCommandContext
} from '../work-room-format'
import { getOptionalMessageIdFlag } from '../work-room-message-id-flag'
import { resolveWorkGroupId } from './work-group-resolution'

/** A refused room call (room-not-linked, not-available, …) is a result, not a thrown RPC error; it still exits 1. */
function printRoomResult<T>(
  response: RuntimeRpcSuccess<WorkRoomResult<T>>,
  json: boolean,
  formatter: (value: { ok: true } & T) => string
): void {
  const { result } = response
  if (!result.ok) {
    process.exitCode = 1
  }
  printResult(response, json, (value) =>
    value.ok ? formatter(value) : formatWorkRoomFailure(value)
  )
}

function commandContext(flags: Map<string, string | boolean>): WorkRoomCommandContext {
  return { group: getOptionalStringFlag(flags, 'group') }
}

/** Polls with short calls: one call held open for a whole load would hit the runtime's 30 s socket idle limit. */
async function waitForRoomLoad(
  client: RuntimeClient,
  jobId: string,
  timeoutMs: number
): Promise<RuntimeRpcSuccess<WorkRoomResult<{ job: WorkRoomLoadJob }>>> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const status = await client.call<WorkRoomResult<{ job: WorkRoomLoadJob }>>(
      'work.roomLoadStatus',
      { jobId }
    )
    const remainingMs = deadline - Date.now()
    if (!status.result.ok || status.result.job.state !== 'running' || remainingMs <= 0) {
      return status
    }
    await new Promise((resolve) =>
      setTimeout(resolve, Math.min(WORK_ROOM_LOAD_POLL_INTERVAL_MS, remainingMs))
    )
  }
}

export const WORK_ROOM_HANDLERS: Record<string, CommandHandler> = {
  'work rooms': async ({ flags, client, cwd, json }) => {
    const groupId = await resolveWorkGroupId(flags, cwd, client)
    const response = await client.call<WorkRoomResult<WorkRoomsView>>('work.rooms', { groupId })
    printRoomResult(response, json, (view) => formatWorkRooms(view, commandContext(flags)))
  },
  'work room-search': async ({ flags, client, cwd, json }) => {
    const groupId = await resolveWorkGroupId(flags, cwd, client)
    const since = getOptionalStringFlag(flags, 'since')
    const response = await client.call<WorkRoomResult<WorkRoomSearchView>>(
      'work.roomSearch',
      {
        groupId,
        query: getRequiredStringFlag(flags, 'query'),
        room: getOptionalStringFlag(flags, 'room'),
        since,
        until: getOptionalStringFlag(flags, 'until'),
        context: getOptionalNonNegativeIntegerFlag(flags, 'context'),
        limit: getOptionalPositiveIntegerFlag(flags, 'limit')
      },
      { timeoutMs: WORK_ROOM_RPC_TIMEOUT_MS }
    )
    printRoomResult(response, json, (view) =>
      formatWorkRoomSearch(view, { since, context: commandContext(flags) })
    )
  },
  'work room-read': async ({ flags, client, cwd, json }) => {
    const around = getOptionalMessageIdFlag(flags, 'around')
    const since = getOptionalStringFlag(flags, 'since')
    const before = getOptionalMessageIdFlag(flags, 'before')
    if ([around, since, before].filter((value) => value !== undefined).length !== 1) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Pass exactly one of --around <id>, --since <YYYY-MM-DD>, or --before <id>'
      )
    }
    const groupId = await resolveWorkGroupId(flags, cwd, client)
    const response = await client.call<WorkRoomResult<WorkRoomReadView>>(
      'work.roomRead',
      {
        groupId,
        room: getRequiredStringFlag(flags, 'room'),
        around,
        context: getOptionalNonNegativeIntegerFlag(flags, 'context'),
        since,
        until: getOptionalStringFlag(flags, 'until'),
        before,
        limit: getOptionalPositiveIntegerFlag(flags, 'limit')
      },
      { timeoutMs: WORK_ROOM_RPC_TIMEOUT_MS }
    )
    printRoomResult(response, json, (view) =>
      formatWorkRoomRead(view, { around, context: commandContext(flags) })
    )
  },
  'work room-attach': async ({ flags, client, cwd, json }) => {
    const id = getOptionalMessageIdFlag(flags, 'id')
    if (id === undefined) {
      throw new RuntimeClientError('invalid_argument', 'Missing required --id <messageId>')
    }
    const groupId = await resolveWorkGroupId(flags, cwd, client)
    const response = await client.call<WorkRoomResult<WorkRoomAttachView>>(
      'work.roomAttach',
      { groupId, room: getRequiredStringFlag(flags, 'room'), id },
      { timeoutMs: WORK_ROOM_RPC_TIMEOUT_MS }
    )
    printRoomResult(response, json, formatWorkRoomAttach)
  },
  'work room-load': async ({ flags, client, cwd, json }) => {
    const days = getOptionalPositiveIntegerFlag(flags, 'days')
    if (days === undefined) {
      throw new RuntimeClientError('invalid_argument', 'Missing required --days')
    }
    const groupId = await resolveWorkGroupId(flags, cwd, client)
    const started = await client.call<WorkRoomResult<WorkRoomLoadStart>>('work.roomLoad', {
      groupId,
      room: getRequiredStringFlag(flags, 'room'),
      days
    })
    const context = commandContext(flags)
    if (!started.result.ok || flags.get('wait') !== true) {
      printRoomResult(started, json, (start) => formatWorkRoomLoadStart(start, context))
      return
    }
    const { alreadyRunning, job } = started.result
    if (!json) {
      console.log(formatWorkRoomLoadStart(started.result, context).split('\n')[0])
    }
    const waitStartedAt = Date.now()
    const status = await waitForRoomLoad(client, job.id, WORK_ROOM_LOAD_WAIT_DEFAULT_MS)
    const finished: RuntimeRpcSuccess<WorkRoomResult<WorkRoomLoadStart>> = status.result.ok
      ? { ...status, result: { ok: true, alreadyRunning, job: status.result.job } }
      : { ...status, result: status.result }
    printRoomResult(finished, json, (value) =>
      formatWorkRoomLoadJob(value.job, Date.now() - waitStartedAt)
    )
    if (finished.result.ok && finished.result.job.state !== 'done') {
      // Why: a script chaining `room-load --wait && room-search` must not search a half-loaded room.
      process.exitCode = 1
    }
  }
}
