import { readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  WORK_ROOM_SEND_TEXT_MAX_CHARS,
  type WorkRoomSendStart,
  type WorkRoomSendsView
} from '../../shared/work-room-send-types'
import type { WorkRoomResult } from '../../shared/work-room-types'
import {
  WORK_ROOM_RPC_TIMEOUT_MS,
  WORK_ROOM_SEND_POLL_INTERVAL_MS,
  WORK_ROOM_SEND_WAIT_MS
} from '../../shared/work-room-timeouts'
import type { CommandHandler } from '../dispatch'
import {
  getOptionalPositiveIntegerFlag,
  getOptionalStringFlag,
  getRequiredStringFlag
} from '../flags'
import { printResult } from '../format'
import { RuntimeClientError, type RuntimeClient, type RuntimeRpcSuccess } from '../runtime-client'
import { formatWorkRoomFailure, type WorkRoomCommandContext } from '../work-room-format'
import {
  formatWorkRoomSendResult,
  formatWorkRoomSends,
  workRoomSendExitCode,
  workRoomSendResultOf,
  type WorkRoomSendCliResult
} from '../work-room-send-format'
import { callerPaneKeyParam } from '../work-room-caller'
import { resolveWorkGroupId } from './work-group-resolution'

type SendResponse = RuntimeRpcSuccess<WorkRoomResult<WorkRoomSendStart>>

// Why: a text file far past the stored cap is a wrong path, not a message.
const TEXT_FILE_MAX_BYTES = WORK_ROOM_SEND_TEXT_MAX_CHARS * 4

function readTextFile(path: string): string {
  let size: number
  try {
    size = statSync(path).size
  } catch {
    throw new RuntimeClientError('invalid_argument', `Cannot read --text-file ${path}`)
  }
  if (size > TEXT_FILE_MAX_BYTES) {
    throw new RuntimeClientError(
      'invalid_argument',
      `--text-file ${path} is too large for a message`
    )
  }
  return readFileSync(path, 'utf8').replace(/^﻿/, '')
}

function messageText(flags: Map<string, string | boolean>, cwd: string): string {
  // Why: presence, not value, so `--text a --text-file b` is refused instead of quietly dropping one.
  const named = (['text', 'text-file'] as const).filter((name) => flags.has(name))
  if (named.length !== 1) {
    throw new RuntimeClientError(
      'invalid_argument',
      'Pass exactly one of --text <message> or --text-file <path>'
    )
  }
  const text =
    named[0] === 'text'
      ? getRequiredStringFlag(flags, 'text')
      : readTextFile(resolve(cwd, getRequiredStringFlag(flags, 'text-file')))
  if (text.trim().length === 0) {
    throw new RuntimeClientError('invalid_argument', 'The message is empty')
  }
  if (Array.from(text).length > WORK_ROOM_SEND_TEXT_MAX_CHARS) {
    throw new RuntimeClientError(
      'invalid_argument',
      `The message is over ${WORK_ROOM_SEND_TEXT_MAX_CHARS} characters`
    )
  }
  return text
}

/** Polls with short calls: a send may take 30 s, the runtime socket's idle limit. */
async function waitForSend(
  client: RuntimeClient,
  started: SendResponse,
  timeoutMs: number
): Promise<{ response: SendResponse; result: WorkRoomSendCliResult }> {
  const deadline = Date.now() + timeoutMs
  let latest = started
  while (latest.result.ok && latest.result.send.state === 'sending') {
    const remainingMs = deadline - Date.now()
    if (remainingMs <= 0) {
      break
    }
    await new Promise((done) =>
      setTimeout(done, Math.min(WORK_ROOM_SEND_POLL_INTERVAL_MS, remainingMs))
    )
    const sendId: string = latest.result.send.id
    try {
      const next = await client.call<WorkRoomResult<WorkRoomSendStart>>('work.roomSendStatus', {
        sendId
      })
      if (!next.result.ok) {
        return { response: latest, result: lostTrack(latest, next.result.message) }
      }
      latest = next
    } catch (error) {
      // Why: the send may already be out; an agent must not read a lost status call as "not sent".
      return {
        response: latest,
        result: lostTrack(latest, error instanceof Error ? error.message : String(error))
      }
    }
  }
  if (!latest.result.ok) {
    const { reason, errorKind, message } = latest.result
    return {
      response: latest,
      result: { ok: false, outcome: 'failed', send: null, failure: { reason, errorKind, message } }
    }
  }
  return { response: latest, result: workRoomSendResultOf(latest.result.send) }
}

function lostTrack(latest: SendResponse, message: string): WorkRoomSendCliResult {
  const send = latest.result.ok ? latest.result.send : null
  return {
    ok: false,
    outcome: 'sending',
    send,
    failure: {
      reason: 'failed',
      errorKind: 'status-unavailable',
      message: `lost track: ${message}`
    }
  }
}

function commandContext(flags: Map<string, string | boolean>): WorkRoomCommandContext {
  return { group: getOptionalStringFlag(flags, 'group') }
}

export const WORK_ROOM_SEND_HANDLERS: Record<string, CommandHandler> = {
  'work room-send': async ({ flags, client, cwd, json }) => {
    const text = messageText(flags, cwd)
    const room = getRequiredStringFlag(flags, 'room')
    const groupId = await resolveWorkGroupId(flags, cwd, client)
    const started = await client.call<WorkRoomResult<WorkRoomSendStart>>(
      'work.roomSend',
      // Why (36): the caller's pane decides whether its send grant lets the message skip review.
      {
        groupId,
        room,
        text,
        review: flags.get('review') === true,
        ...(await callerPaneKeyParam(client))
      },
      { timeoutMs: WORK_ROOM_RPC_TIMEOUT_MS }
    )
    const { response, result } = await waitForSend(client, started, WORK_ROOM_SEND_WAIT_MS)
    process.exitCode = workRoomSendExitCode(result)
    printResult({ ...response, result }, json, (value) =>
      formatWorkRoomSendResult(value, commandContext(flags))
    )
  },
  'work room-sends': async ({ flags, client, cwd, json }) => {
    const groupId = await resolveWorkGroupId(flags, cwd, client)
    const response = await client.call<WorkRoomResult<WorkRoomSendsView>>('work.roomSends', {
      groupId,
      room: getOptionalStringFlag(flags, 'room'),
      limit: getOptionalPositiveIntegerFlag(flags, 'limit')
    })
    if (!response.result.ok) {
      process.exitCode = 1
    }
    printResult(response, json, (value) =>
      value.ok ? formatWorkRoomSends(value, commandContext(flags)) : formatWorkRoomFailure(value)
    )
  }
}
