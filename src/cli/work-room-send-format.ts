import type {
  WorkRoomSendRecord,
  WorkRoomSendState,
  WorkRoomSendsView
} from '../shared/work-room-send-types'
import type { WorkRoomFailure } from '../shared/work-room-types'
import {
  formatWorkRoomFailure,
  workRoomCommand,
  type WorkRoomCommandContext
} from './work-room-format'

export const WORK_ROOM_SEND_OUTCOMES = ['sent', 'review', 'failed', 'unknown', 'sending'] as const
export type WorkRoomSendOutcome = (typeof WORK_ROOM_SEND_OUTCOMES)[number]

/** What `room-send` prints; `--json` carries the whole record. */
export type WorkRoomSendCliResult = {
  /** True when the message went out or waits for review. */
  ok: boolean
  outcome: WorkRoomSendOutcome
  /** Null when the call was refused before anything was recorded. */
  send: WorkRoomSendRecord | null
  /** Why the call was refused, or why the send could no longer be followed. */
  failure?: Omit<WorkRoomFailure, 'ok'>
}

const OUTCOME_BY_STATE: Record<WorkRoomSendState, WorkRoomSendOutcome> = {
  'pending-review': 'review',
  sending: 'sending',
  sent: 'sent',
  failed: 'failed',
  unknown: 'unknown',
  // Why: only the user discards, and a discarded draft never went out.
  discarded: 'failed'
}

export function workRoomSendResultOf(send: WorkRoomSendRecord): WorkRoomSendCliResult {
  const outcome = OUTCOME_BY_STATE[send.state]
  return { ok: outcome === 'sent' || outcome === 'review', outcome, send }
}

/** Kept apart so a script can tell "nothing went out" (1) from "it may have" (4) without parsing text. */
export function workRoomSendExitCode(result: WorkRoomSendCliResult): number {
  switch (result.outcome) {
    case 'sent':
      return 0
    case 'review':
      return result.send?.reviewReason === 'direct-send-off' ? 3 : 0
    case 'failed':
      return 1
    case 'unknown':
      return 4
    case 'sending':
      return 5
  }
}

function describeRoom(send: WorkRoomSendRecord): string {
  return `${send.room.label || send.room.ref} (${send.room.kind}, room=${send.room.ref})`
}

function describeError(send: WorkRoomSendRecord): string {
  return send.error ? `${send.error.kind}: ${send.error.message}` : 'no detail'
}

export function formatWorkRoomSendResult(
  result: WorkRoomSendCliResult,
  context: WorkRoomCommandContext = {}
): string {
  const { send } = result
  const sends = workRoomCommand(context, 'room-sends')
  if (!send) {
    const refused = `Not sent: ${result.failure ? formatWorkRoomFailure(result.failure) : 'no detail'}`
    return result.failure?.reason === 'too-many-drafts'
      ? [
          refused,
          'Too many drafts are waiting for review. Ask the user to send or discard them first in Orca (Integration hub → Messages to send); do not draft more until then.'
        ].join('\n')
      : refused
  }
  const room = describeRoom(send)
  switch (result.outcome) {
    case 'sent': {
      const messageId = send.portal?.messageId
      return `Sent to ${room}${messageId ? `: portal message ${messageId}` : ''}. Send ${send.id}.`
    }
    case 'review':
      return [
        ...(send.reviewReason === 'direct-send-off'
          ? [`Direct sending is off for ${room}, so the message was not sent: it became a draft.`]
          : []),
        `Queued a draft for ${room} for the user's review: send ${send.id}.`,
        'Nothing goes out until the user sends it from the Orca screen; tell the user it is waiting there.'
      ].join('\n')
    case 'unknown':
      return [
        `Could not confirm whether the message reached ${room} (${describeError(send)}). Send ${send.id}.`,
        'Do not send it again. Ask the user to check the messenger.'
      ].join('\n')
    case 'sending':
      return [
        `Still sending to ${room} when the wait ended${result.failure ? ` (${result.failure.message})` : ''}. Send ${send.id}.`,
        `Do not send it again; check how it ended with \`${sends}\`.`
      ].join('\n')
    case 'failed':
      return [
        `Not sent to ${room}: ${describeError(send)}. Send ${send.id}.`,
        'Nothing went out. Do not retry on your own; tell the user.'
      ].join('\n')
  }
}

// Why: local time, since the CLI and the app run on the same desktop.
function formatWhen(at: number): string {
  const date = new Date(at)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

const PREVIEW_CHARS = 100

function preview(send: WorkRoomSendRecord): string {
  // Why: code points, so a cut never splits an emoji's surrogate pair.
  const chars = Array.from((send.editedText ?? send.text).trim().replace(/\r?\n/g, ' ⏎ '))
  const edited = send.editedText !== null ? ' (edited by the user)' : ''
  const text =
    chars.length > PREVIEW_CHARS ? `${chars.slice(0, PREVIEW_CHARS).join('')}…` : chars.join('')
  return `    ${text}${edited}`
}

function recentDetail(send: WorkRoomSendRecord): string {
  if (send.state === 'sent') {
    return send.portal?.messageId ? `  portal message ${send.portal.messageId}` : ''
  }
  return send.error ? `  ${describeError(send)}` : ''
}

export function formatWorkRoomSends(
  view: WorkRoomSendsView,
  context: WorkRoomCommandContext = {}
): string {
  const lines = [`Work: ${view.group.name} (${view.group.id})`]
  if (view.pending.length === 0 && view.recent.length === 0) {
    lines.push(
      `No messenger sends or drafts yet. Send with ${workRoomCommand(context, 'room-send --room <ref> --text-file <path>')}.`
    )
    return lines.join('\n')
  }
  if (view.pending.length > 0) {
    lines.push(`Waiting for the user's review in Orca (${view.pending.length}, oldest first):`)
    for (const send of view.pending) {
      const off = send.reviewReason === 'direct-send-off' ? '  (direct sending off)' : ''
      lines.push(`  ${formatWhen(send.createdAt)}  ${describeRoom(send)}  send ${send.id}${off}`)
      lines.push(preview(send))
    }
  }
  if (view.recent.length > 0) {
    lines.push(`Recent (${view.recent.length}, newest first):`)
    for (const send of view.recent) {
      const at = send.sentAt ?? send.decidedAt ?? send.createdAt
      lines.push(
        `  [${send.state}] ${formatWhen(at)}  ${describeRoom(send)}  ${send.mode}  send ${send.id}${recentDetail(send)}`
      )
      lines.push(preview(send))
    }
  }
  return lines.join('\n')
}
