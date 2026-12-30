import { z } from 'zod'
import { WORK_ROOM_EVENTS } from '../../shared/work-room-types'
import { WorkRoomMessageIdSchema } from '../work-rooms/work-room-message-id-schema'
import { interpretConnectorRun, type ConnectorOutcome } from './connector-output'
import type { ConnectorRunResult } from './connector-process'

const Count = z.number().int().nonnegative()

// Why `catch`: an older or newer connector must never cost the message itself (30 §4).
const RoomAttachment = z
  .object({
    name: z.string(),
    size: z.number().int().nonnegative(),
    ext: z.string(),
    image: z.boolean()
  })
  .optional()
  .catch(undefined)
const RoomEvent = z.enum(WORK_ROOM_EVENTS).optional().catch(undefined)

const RoomMessage = z
  .object({
    id: WorkRoomMessageIdSchema,
    at: z.string().nullable(),
    // Why `catch`: people added on portal 4.0 may have 19-digit numbers; losing one beats losing the read.
    senderSeq: z.number().int().nullable().default(null).catch(null),
    sender: z.string(),
    mine: z.boolean(),
    text: z.string(),
    empty: z.literal(true).optional(),
    attachment: RoomAttachment,
    event: RoomEvent
  })
  // Why: a dropped unknown value must not leave `attachment: undefined` behind in --json.
  .transform(({ attachment, event, ...message }) => ({
    ...message,
    ...(attachment ? { attachment } : {}),
    ...(event ? { event } : {})
  }))

const RoomCoverage = z.object({
  from: z.string().nullable(),
  to: z.string(),
  count: Count,
  reachedPortalEnd: z.boolean()
})

const ConnectorRoomSyncReport = z.object({
  key: z.string(),
  coverage: RoomCoverage,
  added: z.object({ newer: Count, older: Count }),
  reachedPortalEnd: z.boolean(),
  durationMs: Count
})
export type ConnectorRoomSyncReport = z.infer<typeof ConnectorRoomSyncReport>

const ConnectorRoomSearchReport = z.object({
  query: z.string(),
  hits: z.array(
    z.object({
      key: z.string(),
      message: RoomMessage,
      before: z.array(RoomMessage),
      after: z.array(RoomMessage)
    })
  ),
  matched: Count,
  truncated: z.boolean(),
  coverage: z.record(z.string(), RoomCoverage.nullable())
})
export type ConnectorRoomSearchReport = z.infer<typeof ConnectorRoomSearchReport>

const ConnectorRoomReadReport = z.object({
  key: z.string(),
  coverage: RoomCoverage.nullable(),
  messages: z.array(RoomMessage),
  truncated: z.boolean(),
  nextBefore: WorkRoomMessageIdSchema.nullable()
})
export type ConnectorRoomReadReport = z.infer<typeof ConnectorRoomReadReport>

const ConnectorRoomForgetReport = z.object({ key: z.string(), removed: z.boolean() })
export type ConnectorRoomForgetReport = z.infer<typeof ConnectorRoomForgetReport>

/** 30 §4: the file portal-connector saved under `--out`; `reused` when the same name and size was there already. */
const ConnectorRoomAttachReport = z.object({
  path: z.string().min(1),
  name: z.string(),
  size: Count,
  image: z.boolean(),
  reused: z.boolean()
})
export type ConnectorRoomAttachReport = z.infer<typeof ConnectorRoomAttachReport>

// Why no contract check: room commands carry no contractVersion; `status` and `pull` vouch for it.
const ROOM_RUN = { acceptExitCodes: [0], requireContract: false } as const

/** 10 is a failure body (auth-required), and 1 is busy or a failed page. */
export function interpretRoomSyncRun(
  run: ConnectorRunResult
): ConnectorOutcome<ConnectorRoomSyncReport> {
  return interpretConnectorRun(run, ConnectorRoomSyncReport, ROOM_RUN)
}

export function interpretRoomSearchRun(
  run: ConnectorRunResult
): ConnectorOutcome<ConnectorRoomSearchReport> {
  return interpretConnectorRun(run, ConnectorRoomSearchReport, ROOM_RUN)
}

/** 1 with `not-found` when the `--around` message is not cached. */
export function interpretRoomReadRun(
  run: ConnectorRunResult
): ConnectorOutcome<ConnectorRoomReadReport> {
  return interpretConnectorRun(run, ConnectorRoomReadReport, ROOM_RUN)
}

export function interpretRoomForgetRun(
  run: ConnectorRunResult
): ConnectorOutcome<ConnectorRoomForgetReport> {
  return interpretConnectorRun(run, ConnectorRoomForgetReport, ROOM_RUN)
}

/** 1 with `not-found` or `too-large`, 10 with `auth-required`; it never logs in again. */
export function interpretRoomAttachRun(
  run: ConnectorRunResult
): ConnectorOutcome<ConnectorRoomAttachReport> {
  return interpretConnectorRun(run, ConnectorRoomAttachReport, ROOM_RUN)
}
