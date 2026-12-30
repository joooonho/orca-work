import type {
  WorkRoomLinkFailure,
  WorkRoomLinkJob,
  WorkRoomLinkView,
  WorkRoomResult,
  WorkRoomUnlinkView
} from '../../shared/work-room-types'
import {
  WORK_ROOM_LINK_WAIT_MS,
  WORK_ROOM_LOAD_POLL_INTERVAL_MS
} from '../../shared/work-room-timeouts'
import type { CommandHandler } from '../dispatch'
import { getOptionalStringFlag, getRequiredStringFlag } from '../flags'
import { printResult } from '../format'
import { RuntimeClientError, type RuntimeClient, type RuntimeRpcSuccess } from '../runtime-client'
import { formatWorkRoomFailure, type WorkRoomCommandContext } from '../work-room-format'
import {
  formatWorkRoomLinkFailure,
  formatWorkRoomLinked,
  formatWorkRoomUnlinked
} from '../work-room-link-format'
import { callerPaneKeyParam } from '../work-room-caller'
import { resolveWorkGroupId } from './work-group-resolution'

type LinkJobResponse = RuntimeRpcSuccess<WorkRoomResult<{ job: WorkRoomLinkJob }>>

/** What `room-link` prints: the finished job, flattened so `--json` reads `alreadyLinked` and `warnings[]` at the top. */
export type WorkRoomLinkCliResult =
  | ({ ok: true; jobId: string } & WorkRoomLinkView)
  | ({ ok: false; jobId?: string } & WorkRoomLinkFailure)

/** Polls with short calls: one call held open while the connector lists rooms could hit the 30 s socket idle limit. */
async function waitForRoomLink(
  client: RuntimeClient,
  started: LinkJobResponse,
  timeoutMs: number
): Promise<LinkJobResponse> {
  const deadline = Date.now() + timeoutMs
  let latest = started
  while (latest.result.ok && latest.result.job.state === 'running') {
    const remainingMs = deadline - Date.now()
    if (remainingMs <= 0) {
      break
    }
    await new Promise((resolve) =>
      setTimeout(resolve, Math.min(WORK_ROOM_LOAD_POLL_INTERVAL_MS, remainingMs))
    )
    latest = await client.call<WorkRoomResult<{ job: WorkRoomLinkJob }>>('work.roomLinkStatus', {
      jobId: latest.result.job.id
    })
  }
  return latest
}

function flatten(response: LinkJobResponse, waitedMs: number): WorkRoomLinkCliResult {
  const { result } = response
  if (!result.ok) {
    const { reason, errorKind, message } = result
    return { ok: false, reason, errorKind, message }
  }
  const { job } = result
  if (job.state === 'done' && job.result) {
    return { ok: true, jobId: job.id, ...job.result }
  }
  if (job.state === 'failed' && job.failure) {
    return { ok: false, jobId: job.id, ...job.failure }
  }
  return {
    ok: false,
    jobId: job.id,
    reason: 'busy',
    errorKind: 'link-still-running',
    message: `Still listing the connector's rooms after ${Math.round(waitedMs / 1000)} s (job ${job.id}); nothing is known to be linked yet. Run the same command again shortly.`
  }
}

function commandContext(flags: Map<string, string | boolean>): WorkRoomCommandContext {
  return { group: getOptionalStringFlag(flags, 'group') }
}

export const WORK_ROOM_LINK_HANDLERS: Record<string, CommandHandler> = {
  'work room-link': async ({ flags, client, cwd, json }) => {
    // Why: presence, not value, so `--room --query x` is refused instead of quietly dropping --room.
    const named = (['room', 'query'] as const).filter((name) => flags.has(name))
    if (named.length !== 1) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Pass exactly one of --room <ref> or --query <room name>'
      )
    }
    const by = named[0]
    const value = getRequiredStringFlag(flags, by)
    const groupId = await resolveWorkGroupId(flags, cwd, client)
    const waitStartedAt = Date.now()
    const started = await client.call<WorkRoomResult<{ job: WorkRoomLinkJob }>>('work.roomLink', {
      groupId,
      [by]: value,
      // Why (36): the linking terminal is the one that hears about the room from now on.
      ...(await callerPaneKeyParam(client))
    })
    const finished = await waitForRoomLink(client, started, WORK_ROOM_LINK_WAIT_MS)
    const result = flatten(finished, Date.now() - waitStartedAt)
    if (!result.ok) {
      // Why: an agent must not read a refusal or a list of candidates as a link made.
      process.exitCode = 1
    }
    const context = commandContext(flags)
    printResult({ ...finished, result }, json, (value) =>
      value.ok ? formatWorkRoomLinked(value, context) : formatWorkRoomLinkFailure(value, context)
    )
  },
  'work room-unlink': async ({ flags, client, cwd, json }) => {
    const room = getRequiredStringFlag(flags, 'room')
    const groupId = await resolveWorkGroupId(flags, cwd, client)
    const response = await client.call<WorkRoomResult<WorkRoomUnlinkView>>('work.roomUnlink', {
      groupId,
      room
    })
    if (!response.result.ok) {
      process.exitCode = 1
    }
    printResult(response, json, (value) =>
      value.ok ? formatWorkRoomUnlinked(value) : formatWorkRoomFailure(value)
    )
  }
}
