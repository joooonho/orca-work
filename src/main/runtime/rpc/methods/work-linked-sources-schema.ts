import { z } from 'zod'
import {
  CONNECTOR_REF_MAX_LENGTH,
  CONNECTOR_REF_PATTERN,
  WORK_LINKED_SOURCE_KINDS,
  WORK_ROOM_NOTIFY_MODES
} from '../../../../shared/work-linked-sources'

const ConnectorRef = z
  .string()
  .max(CONNECTOR_REF_MAX_LENGTH)
  .regex(CONNECTOR_REF_PATTERN, 'Expected a connector ref such as direct-2291')

/** Shared by the runtime RPC and the desktop IPC; the store still dedupes and caps the list. */
export const WorkLinkedSourcesArg = z.array(
  z.object({
    connectorId: z.string().trim().min(1),
    source: z.string().trim().min(1),
    kind: z.enum(WORK_LINKED_SOURCE_KINDS),
    ref: ConnectorRef,
    label: z.string(),
    fetchKey: ConnectorRef,
    allowDirectSend: z.boolean().default(false),
    linkedAt: z.number().finite(),
    notify: z.enum(WORK_ROOM_NOTIFY_MODES).optional(),
    notifyKeywords: z.array(z.string()).max(50).optional()
  })
)
