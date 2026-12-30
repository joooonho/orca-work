import { realpath } from 'node:fs/promises'
import { isAbsolute, relative } from 'node:path'
import type { WorkLinkedSource } from '../../shared/work-linked-sources'
import type { WorkRoomMessageId } from '../../shared/work-room-message-id'
import type { WorkRoomAttachView, WorkRoomResult } from '../../shared/work-room-types'
import { WORK_ROOM_ATTACH_TIMEOUT_MS } from '../../shared/work-room-timeouts'
import type { ConnectorFailure } from '../intake/connector-output'
import type { ConnectorRoomCommands } from '../intake/connector-room-commands'
import type { WorkRoomAttachmentFolders } from './work-room-attachments'
import { toWorkRoomFailure, workRoomFailure, workRoomIdentity } from './work-room-scope'

export type WorkRoomAttachRequest = { groupId: string; room: string; id: WorkRoomMessageId }

/** room-attach's own kinds read as sentences; anything else keeps the shared room wording. */
function toAttachFailure(failure: ConnectorFailure, room: string, id: WorkRoomMessageId) {
  if (failure.exitClass === 'auth-required') {
    return toWorkRoomFailure(failure)
  }
  if (failure.errorKind === 'not-found') {
    return workRoomFailure(
      'not-found',
      failure.errorKind,
      `Message ${id} in room ${room} has no attachment to fetch: it is not in the room, carries no file, or the file was deleted (${failure.message}).`
    )
  }
  if (failure.errorKind === 'too-large') {
    return workRoomFailure(
      'too-large',
      failure.errorKind,
      `The attachment of message ${id} is over the 50 MiB limit, so it was not fetched. Ask the user to open it in the messenger.`
    )
  }
  if (failure.errorKind === 'usage') {
    return workRoomFailure(
      'failed',
      failure.errorKind,
      `The configured portal-connector cannot fetch attachments yet; update it (${failure.message}).`
    )
  }
  return toWorkRoomFailure(failure)
}

function directlyInside(folder: string, path: string): boolean {
  const inside = relative(folder, path)
  return inside !== '' && !inside.startsWith('..') && !isAbsolute(inside)
}

/** The connector may report the folder resolved (macOS `/var` → `/private/var`). */
async function isInside(folder: string, path: string): Promise<boolean> {
  if (!isAbsolute(path)) {
    return false
  }
  return directlyInside(folder, path) || directlyInside(await realpath(folder), path)
}

/** Saves one attachment of a room the Work links into that Work's own folder. */
export async function attachWorkRoomFile(input: {
  commands: ConnectorRoomCommands
  folders: WorkRoomAttachmentFolders
  groupId: string
  room: WorkLinkedSource
  id: WorkRoomMessageId
}): Promise<WorkRoomResult<WorkRoomAttachView>> {
  const { room, id } = input
  let folder: string | null
  try {
    folder = await input.folders.prepare(input.groupId, room.fetchKey)
  } catch (error) {
    return workRoomFailure(
      'failed',
      'attachment-folder',
      `Could not prepare the attachment folder: ${String(error)}`
    )
  }
  if (!folder) {
    return workRoomFailure(
      'not-available',
      'no-attachment-folder',
      'This app has no folder to save attachments in.'
    )
  }
  const outcome = await input.commands.roomAttach(
    room.fetchKey,
    id,
    folder,
    WORK_ROOM_ATTACH_TIMEOUT_MS
  )
  if (!outcome.ok) {
    return toAttachFailure(outcome, room.ref, id)
  }
  const { path, name, size, image, reused } = outcome.value
  // Why: agents open this path as is, so it must be the folder Orca handed over, nowhere else.
  if (!(await isInside(folder, path))) {
    return workRoomFailure(
      'failed',
      'invalid-output',
      `The connector reported a path outside ${folder}: ${path}`
    )
  }
  return { ok: true, room: workRoomIdentity(room), id, path, name, size, image, reused }
}
