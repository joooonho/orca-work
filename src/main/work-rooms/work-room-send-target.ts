import type { IntakeSettings } from '../../shared/intake-types'
import type { ProjectGroup } from '../../shared/types'
import type { WorkLinkedSource } from '../../shared/work-linked-sources'
import {
  WORK_ROOM_SEND_TEXT_MAX_CHARS,
  type WorkRoomSendError,
  type WorkRoomSendRecord
} from '../../shared/work-room-send-types'
import type { WorkRoomFailure } from '../../shared/work-room-types'
import type { ConnectorRunner } from '../intake/connector-process'
import {
  createConnectorSendCommand,
  resolveSendExecutable,
  type ConnectorSendCommand
} from '../intake/connector-send-commands'
import {
  WORK_ROOM_LOGIN_HINT,
  connectorMismatchFailure,
  resolveWorkRoomScope,
  workRoomFailure
} from './work-room-scope'

export type WorkRoomSendTarget = {
  group: ProjectGroup
  room: WorkLinkedSource
  send: ConnectorSendCommand
}

/**
 * The room a send may go to, read again at every step: a draft sent hours later
 * goes only to a room the Work still links, under the fetchKey it has then.
 */
export function resolveWorkRoomSendTarget(
  groups: readonly ProjectGroup[],
  settings: Pick<IntakeSettings, 'connectorId' | 'connectorPath'>,
  request: { groupId: string; room: string },
  run: ConnectorRunner
): WorkRoomSendTarget | WorkRoomFailure {
  const scope = resolveWorkRoomScope(groups, request)
  if ('ok' in scope) {
    return scope
  }
  const room = scope.rooms[0]
  if (room.connectorId !== settings.connectorId) {
    return connectorMismatchFailure(room)
  }
  const executable = resolveSendExecutable(settings)
  if (!executable.ok) {
    return workRoomFailure('not-configured', executable.errorKind, executable.message)
  }
  return { group: scope.group, room, send: createConnectorSendCommand(executable.path, run) }
}

/** A dry-run's refusal; nothing was queued, so it is the call's own answer. */
export function sendCheckFailure(error: WorkRoomSendError): WorkRoomFailure {
  if (error.kind === 'too-long') {
    const limit = error.limit ? ` of ${error.limit} characters` : ''
    return {
      ...workRoomFailure(
        'too-long',
        error.kind,
        `The text is over the messenger's limit${limit}; nothing was queued or sent. Shorten it; a message is never split. (${error.message})`
      ),
      ...(error.limit ? { limit: error.limit } : {})
    }
  }
  if (error.kind === 'auth-required') {
    return workRoomFailure('auth-required', error.kind, WORK_ROOM_LOGIN_HINT)
  }
  return workRoomFailure('failed', error.kind, error.message)
}

/** The user's edit is longer than Orca keeps; the draft still waits with the text it had. */
export function editTooLongFailure(): WorkRoomFailure {
  return {
    ...workRoomFailure(
      'too-long',
      'too-long',
      `The text is over Orca's limit of ${WORK_ROOM_SEND_TEXT_MAX_CHARS} characters; nothing was sent and the draft is still waiting. Shorten it and send again.`
    ),
    limit: WORK_ROOM_SEND_TEXT_MAX_CHARS
  }
}

/** No send record by that id. */
export function notFound(sendId: string): WorkRoomFailure {
  return workRoomFailure('not-found', 'send-not-found', `No room send ${sendId}`)
}

export function alreadyDecided(record: WorkRoomSendRecord): WorkRoomFailure {
  return workRoomFailure(
    'already-decided',
    'already-decided',
    `Send ${record.id} is ${record.state}, not waiting for review; nothing changed.`
  )
}

/** One send at a time per room, in the order the sends were decided. */
export class WorkRoomSendLanes {
  private readonly tails = new Map<string, Promise<void>>()

  run(lane: string, task: () => Promise<void>): Promise<void> {
    const next = (this.tails.get(lane) ?? Promise.resolve()).then(task)
    const tail = next.catch(() => {})
    this.tails.set(lane, tail)
    void tail.then(() => {
      if (this.tails.get(lane) === tail) {
        this.tails.delete(lane)
      }
    })
    return next
  }
}
