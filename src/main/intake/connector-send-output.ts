import { z } from 'zod'
import type { WorkRoomSendError, WorkRoomSendPortal } from '../../shared/work-room-send-types'
import { WorkRoomMessageIdSchema } from '../work-rooms/work-room-message-id-schema'
import { SUPPORTED_CONNECTOR_CONTRACT_VERSIONS } from './connector-output'
import type { ConnectorRunResult } from './connector-process'

// Contract: 23-2차-발송-계약 §5. A send is never retried, so this decides one thing above all: could it have gone out?

// Why: code and messageId are left out when the portal sent none; that alone is no failure (§5).
const Portal = z.object({
  status: z.number(),
  code: z
    .union([z.string(), z.number()])
    .nullish()
    .transform((code) => (code === null || code === undefined ? null : String(code))),
  messageId: WorkRoomMessageIdSchema.nullish(),
  body: z.unknown().optional(),
  bodyTruncated: z.boolean().optional()
})

const SendReport = z.object({
  ok: z.literal(true),
  // Why: zod 4 treats an unknown key as required; a missing version must reach the contract check.
  contractVersion: z.unknown().optional(),
  // Why: null only for `--self --dry-run`, which Orca never runs; accepted rather than misread as a failure.
  key: z.string().nullable(),
  kind: z.enum(['direct', 'group']),
  cmid: z.number().int(),
  dryRun: z.boolean(),
  sentText: z.string(),
  chars: z.number().int().nonnegative(),
  portal: Portal.nullable()
})

const SendFailureBody = z.object({
  error: z.object({ kind: z.string(), message: z.string() }),
  delivered: z.enum(['no', 'unknown']).optional(),
  portal: Portal.nullish(),
  limit: z.number().int().positive().optional()
})

export type ConnectorSendReport = {
  key: string | null
  kind: 'direct' | 'group'
  cmid: number
  dryRun: boolean
  sentText: string
  chars: number
  portal: WorkRoomSendPortal | null
}

export type ConnectorSendOutcome =
  | { ok: true; report: ConnectorSendReport }
  | { ok: false; error: WorkRoomSendError; portal: WorkRoomSendPortal | null }

// Why: Node names a binary that never started as `spawn <path> <code>`; any other spawnError ran first.
const NEVER_STARTED = /^spawn .+ (ENOENT|EACCES|ENOEXEC|EPERM|ENOTDIR)$/

function toPortal(portal: z.infer<typeof Portal> | null | undefined): WorkRoomSendPortal | null {
  return portal
    ? {
        status: portal.status,
        code: portal.code,
        messageId: portal.messageId ?? null,
        body: portal.body ?? null,
        bodyTruncated: portal.bodyTruncated === true
      }
    : null
}

function lastLine(text: string): string {
  return text.trim().split('\n').at(-1)?.trim() ?? ''
}

function failed(
  kind: string,
  message: string,
  delivered: WorkRoomSendError['delivered'],
  extra: { portal?: WorkRoomSendPortal | null; limit?: number } = {}
): Extract<ConnectorSendOutcome, { ok: false }> {
  return {
    ok: false,
    error: { kind, message, delivered, ...(extra.limit ? { limit: extra.limit } : {}) },
    portal: extra.portal ?? null
  }
}

/** A dry-run never posts, so only a real send can end `unknown`. */
export function interpretSendRun(
  run: ConnectorRunResult,
  options: { dryRun: boolean }
): ConnectorSendOutcome {
  const unsure: WorkRoomSendError['delivered'] = options.dryRun ? 'no' : 'unknown'
  const stderr = lastLine(run.stderr)
  const detail = stderr ? `: ${stderr}` : ''
  if (run.spawnError) {
    return failed('spawn', run.spawnError, NEVER_STARTED.test(run.spawnError) ? 'no' : unsure)
  }
  if (run.timedOut) {
    return failed('timeout', `portal-connector-send did not finish in time${detail}`, unsure)
  }
  let body: unknown
  try {
    body = JSON.parse(run.stdout.trim())
  } catch {
    return failed('invalid-output', `portal-connector-send stdout is not JSON${detail}`, unsure)
  }
  const refusal = SendFailureBody.safeParse(body)
  if (refusal.success) {
    const { error, delivered, portal, limit } = refusal.data
    // Why: the connector alone knows whether the portal may have stored it (§5); a failure without that answer is unsure.
    return failed(error.kind, error.message, options.dryRun ? 'no' : (delivered ?? unsure), {
      portal: toPortal(portal),
      limit
    })
  }
  const parsed = SendReport.safeParse(body)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return failed(
      'invalid-output',
      `portal-connector-send output does not match the contract: ${issue?.path.join('.') ?? ''} ${issue?.message ?? ''}`,
      unsure
    )
  }
  const { contractVersion, portal, key, kind, cmid, dryRun, sentText, chars } = parsed.data
  if (dryRun !== options.dryRun) {
    return failed(
      'contract',
      `portal-connector-send answered dryRun ${dryRun} to a ${options.dryRun ? 'dry run' : 'send'}`,
      dryRun ? 'no' : 'unknown'
    )
  }
  // Why: only a dry-run can refuse an unknown contract safely; a real send has already gone out.
  if (options.dryRun && !SUPPORTED_CONNECTOR_CONTRACT_VERSIONS.includes(contractVersion)) {
    return failed(
      'contract',
      `portal-connector-send contractVersion ${JSON.stringify(contractVersion) ?? 'missing'} is not supported`,
      'no'
    )
  }
  return {
    ok: true,
    report: { key, kind, cmid, dryRun, sentText, chars, portal: toPortal(portal) }
  }
}
