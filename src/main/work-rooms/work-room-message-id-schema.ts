import { z } from 'zod'
import { toWorkRoomMessageId, type WorkRoomMessageId } from '../../shared/work-room-message-id'

/** Accepts a number (older connector or caller) or a decimal string; always yields the string. */
export const WorkRoomMessageIdSchema = z
  .union([z.number(), z.string()])
  .transform((value, context): WorkRoomMessageId => {
    const id = toWorkRoomMessageId(value)
    if (id === null) {
      context.addIssue({ code: 'custom', message: 'Expected a decimal message id' })
      return z.NEVER
    }
    return id
  })
