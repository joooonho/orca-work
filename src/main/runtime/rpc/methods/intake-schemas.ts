import { z } from 'zod'
import { INTAKE_CANDIDATE_TABS } from '../../../../shared/intake-hub-types'
import {
  INTAKE_CANDIDATE_STATES,
  INTAKE_ROUND_SOURCES,
  INTAKE_UNDATED_ITEM_POLICIES
} from '../../../../shared/intake-types'
import {
  CONNECTOR_REF_MAX_LENGTH,
  CONNECTOR_REF_PATTERN
} from '../../../../shared/work-linked-sources'

/** Shared by the runtime RPC and the desktop IPC so the boundary rules are written once. */
const CalendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD')
const CandidateId = z.string().min(1, 'Missing candidate id')
const RoomRef = z
  .string()
  .min(1, 'Missing room ref')
  .max(CONNECTOR_REF_MAX_LENGTH)
  .regex(CONNECTOR_REF_PATTERN, 'Expected a room ref such as direct-2291')

export const IntakeStatusArgs = z.object({ probe: z.boolean().optional() }).optional()

export const IntakeConfigArgs = z
  .object({
    connectorPath: z.string().nullable().optional(),
    baseFolder: z.string().nullable().optional(),
    subPathFormat: z.string().min(1).optional(),
    weekStartDay: z.number().int().min(0).max(6).optional(),
    undatedItem: z.enum(INTAKE_UNDATED_ITEM_POLICIES).optional()
  })
  .optional()

export const IntakeRoundsArgs = z
  .object({ limit: z.number().int().positive().optional() })
  .optional()

/** Without a source the round reads both messenger and mail. */
export const IntakeRunNowArgs = z
  .object({ source: z.enum(INTAKE_ROUND_SOURCES).optional() })
  .optional()

export const IntakeListArgs = z
  .object({
    state: z.enum([...INTAKE_CANDIDATE_STATES, 'all']).optional(),
    tab: z
      .enum(Object.keys(INTAKE_CANDIDATE_TABS) as [keyof typeof INTAKE_CANDIDATE_TABS])
      .optional(),
    roundId: z.string().min(1).optional()
  })
  .optional()

export const IntakeAcceptArgs = z.object({
  candidateId: CandidateId,
  as: z.enum(['work', 'item', 'attach']).optional(),
  workId: z.string().min(1).optional(),
  title: z.string().optional(),
  /** null drops the date the connector found. */
  date: CalendarDate.nullable().optional(),
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:mm')
    .optional()
})

export const IntakeCandidateArgs = z.object({ candidateId: CandidateId })

export const IntakeRoundArgs = z.object({ roundId: z.string().min(1, 'Missing round id') })

export const IntakeRevertArgs = z
  .object({
    candidateId: z.string().min(1).optional(),
    roundId: z.string().min(1).optional(),
    force: z.boolean().optional()
  })
  .refine((args) => Boolean(args.candidateId) !== Boolean(args.roundId), {
    message: 'Pass exactly one of candidateId or roundId'
  })

export const IntakeReadArgs = z.object({ roomRef: RoomRef })

export const IntakeConversationArgs = z.object({
  roomRef: RoomRef,
  refs: z.array(z.string().min(1).max(64)).min(1).max(200)
})

export const IntakePreviewFolderArgs = z.object({
  candidateId: CandidateId,
  title: z.string().max(500).optional()
})

// Why: no `.describe`, defaults, or echoed values here; a parse failure must never repeat the password.
export const IntakeLoginArgs = z.object({
  username: z.string().trim().min(1).max(256),
  password: z.string().min(1).max(1024)
})
