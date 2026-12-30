import {
  FIRST_WORK_ROOM_MESSAGE_ID,
  toWorkRoomMessageId,
  type WorkRoomMessageId
} from '../shared/work-room-message-id'
import { getOptionalStringFlag } from './flags'
import { RuntimeClientError } from './runtime-client'

/** Never goes through `Number`, which would change the last digits of a 19-digit id. */
export function getOptionalMessageIdFlag(
  flags: Map<string, string | boolean>,
  name: string
): WorkRoomMessageId | undefined {
  const value = getOptionalStringFlag(flags, name)
  if (value === undefined) {
    return undefined
  }
  const id = toWorkRoomMessageId(value)
  if (id === null || id === FIRST_WORK_ROOM_MESSAGE_ID) {
    throw new RuntimeClientError('invalid_argument', `Invalid message id for --${name}`)
  }
  return id
}
