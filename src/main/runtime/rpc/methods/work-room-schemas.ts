import { z } from 'zod'
import {
  CONNECTOR_REF_MAX_LENGTH,
  CONNECTOR_REF_PATTERN,
  WORK_ROOM_NOTIFY_KEYWORDS_MAX,
  WORK_ROOM_NOTIFY_MODES
} from '../../../../shared/work-linked-sources'
import {
  WORK_ROOM_GRANT_LEVELS,
  WORK_ROOM_GRANT_PURPOSE_MAX_CHARS
} from '../../../../shared/work-room-grants'
import { FIRST_WORK_ROOM_MESSAGE_ID } from '../../../../shared/work-room-message-id'
import { WORK_ROOM_SEND_TEXT_MAX_CHARS } from '../../../../shared/work-room-send-types'
import { WORK_ROOM_LOAD_MAX_DAYS } from '../../../../shared/work-room-timeouts'
import { WorkRoomMessageIdSchema } from '../../../work-rooms/work-room-message-id-schema'

const GroupId = z.string().min(1, 'Missing Work id')
const RoomRef = z
  .string()
  .min(1, 'Missing room ref')
  .max(CONNECTOR_REF_MAX_LENGTH)
  .regex(CONNECTOR_REF_PATTERN, 'Expected a room ref such as direct-2291')
const CalendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD')
const MessageId = WorkRoomMessageIdSchema.refine(
  (id) => id !== FIRST_WORK_ROOM_MESSAGE_ID,
  'Expected a positive message id'
)

function inOrder(args: { since?: string; until?: string }): boolean {
  return !args.since || !args.until || args.since <= args.until
}
const ORDER_MESSAGE = { message: 'since must not be later than until' }

export const WorkRoomsArgs = z.object({ groupId: GroupId })

/** Ranges follow the connector's room-search; it would refuse anything wider as a usage error. */
export const WorkRoomSearchArgs = z
  .object({
    groupId: GroupId,
    query: z
      .string()
      .trim()
      .min(1, 'Missing query')
      .max(500)
      .refine((value) => !value.includes('\0'), 'Query must not contain NUL'),
    room: RoomRef.optional(),
    since: CalendarDate.optional(),
    until: CalendarDate.optional(),
    context: z.number().int().min(0).max(50).optional(),
    limit: z.number().int().min(1).max(200).optional()
  })
  .refine(inOrder, ORDER_MESSAGE)

/** Exactly one of around, since, or before, each with only its own options. */
export const WorkRoomReadArgs = z
  .object({
    groupId: GroupId,
    room: RoomRef,
    around: MessageId.optional(),
    context: z.number().int().min(0).max(250).optional(),
    since: CalendarDate.optional(),
    until: CalendarDate.optional(),
    before: MessageId.optional(),
    limit: z.number().int().min(1).max(500).optional()
  })
  .refine(
    (args) =>
      [args.around, args.since, args.before].filter((value) => value !== undefined).length === 1,
    { message: 'Pass exactly one of around, since, or before' }
  )
  .refine((args) => args.context === undefined || args.around !== undefined, {
    message: 'context goes with around'
  })
  .refine((args) => args.until === undefined || args.since !== undefined, {
    message: 'until goes with since'
  })
  .refine((args) => args.limit === undefined || args.around === undefined, {
    message: 'limit goes with since or before'
  })
  .refine(inOrder, ORDER_MESSAGE)

export const WorkRoomAttachArgs = z.object({ groupId: GroupId, room: RoomRef, id: MessageId })

export const WorkRoomLoadArgs = z.object({
  groupId: GroupId,
  room: RoomRef,
  days: z.number().int().min(1).max(WORK_ROOM_LOAD_MAX_DAYS)
})

export const WorkRoomLoadStatusArgs = z.object({ jobId: z.string().min(1, 'Missing job id') })

/** A room name for room-link --query; matched against room names only, never sent to the connector. */
const RoomName = z
  .string()
  .trim()
  .min(1, 'Missing room name')
  .max(200)
  .refine((value) => !value.includes('\0'), 'Room name must not contain NUL')

/** The calling terminal's `ORCA_PANE_KEY` (36); identifies, never authenticates. */
export const CallerPaneKey = z.string().min(1).max(512).optional()

export const WorkRoomLinkArgs = z
  .object({
    groupId: GroupId,
    room: RoomRef.optional(),
    query: RoomName.optional(),
    callerPaneKey: CallerPaneKey
  })
  .refine((args) => (args.room === undefined) !== (args.query === undefined), {
    message: 'Pass exactly one of room or query'
  })

export const WorkRoomLinkStatusArgs = z.object({ jobId: z.string().min(1, 'Missing job id') })

export const WorkRoomUnlinkArgs = z.object({ groupId: GroupId, room: RoomRef })

const TerminalHandle = z.string().min(1, 'Missing terminal handle').max(256)

/** `terminal` names another agent; without it the grant goes to the caller's own pane. */
export const WorkRoomGrantArgs = z.object({
  groupId: GroupId,
  room: RoomRef,
  level: z.enum(WORK_ROOM_GRANT_LEVELS),
  terminal: TerminalHandle.optional(),
  callerPaneKey: CallerPaneKey,
  until: z.number().int().positive().optional(),
  purpose: z
    .string()
    .max(
      WORK_ROOM_GRANT_PURPOSE_MAX_CHARS,
      `Purpose is over ${WORK_ROOM_GRANT_PURPOSE_MAX_CHARS} characters`
    )
    .refine((value) => !value.includes('\0'), 'Purpose must not contain NUL')
    .optional()
})

export const WorkRoomRevokeArgs = z.object({
  groupId: GroupId,
  room: RoomRef,
  terminal: TerminalHandle.optional(),
  callerPaneKey: CallerPaneKey,
  grantId: z.string().min(1).optional()
})

export const WorkRoomGrantsArgs = z.object({ groupId: GroupId, room: RoomRef.optional() })

/** At least one setting; `notifyKeywords: []` clears the keywords. */
export const WorkRoomConfigArgs = z
  .object({
    groupId: GroupId,
    room: RoomRef,
    allowDirectSend: z.boolean().optional(),
    notify: z.enum(WORK_ROOM_NOTIFY_MODES).optional(),
    notifyKeywords: z
      .array(z.string().max(200))
      .max(WORK_ROOM_NOTIFY_KEYWORDS_MAX, `At most ${WORK_ROOM_NOTIFY_KEYWORDS_MAX} keywords`)
      .optional()
  })
  .refine(
    (args) =>
      args.allowDirectSend !== undefined ||
      args.notify !== undefined ||
      args.notifyKeywords !== undefined,
    { message: 'Pass at least one of allowDirectSend, notify, or notifyKeywords' }
  )

function sendTextRules(text: z.ZodString) {
  return text
    .refine((value) => value.trim().length > 0, 'Missing text')
    .refine((value) => !value.includes('\0'), 'Text must not contain NUL')
}

/** The body as the PM or the user wrote it; the connector adds the AI mark. */
const SendText = sendTextRules(
  z
    .string()
    .max(WORK_ROOM_SEND_TEXT_MAX_CHARS, `Text is over ${WORK_ROOM_SEND_TEXT_MAX_CHARS} characters`)
)
// Why: an edit over the limit is answered as too-long with the limit by the send service, not refused as bad arguments.
const EditedSendText = sendTextRules(z.string())
const SendId = z.string().min(1, 'Missing send id')

export const WorkRoomSendArgs = z.object({
  groupId: GroupId,
  room: RoomRef,
  text: SendText,
  review: z.boolean().default(false),
  callerPaneKey: CallerPaneKey
})

export const WorkRoomSendStatusArgs = z.object({ sendId: SendId })

export const WorkRoomSendsArgs = z.object({
  groupId: GroupId,
  room: RoomRef.optional(),
  limit: z.number().int().min(1).max(200).optional()
})

// Screen-only calls (desktop IPC); the runtime RPC never takes these.

export const WorkRoomSendApproveArgs = z.object({ sendId: SendId, text: EditedSendText.optional() })

export const WorkRoomSendDiscardArgs = z.object({ sendId: SendId })

export const WorkRoomSendListArgs = z.object({ groupId: GroupId })

export const WorkRoomDirectSendArgs = z.object({
  groupId: GroupId,
  room: RoomRef,
  allow: z.boolean()
})
