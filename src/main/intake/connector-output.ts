import { z } from 'zod'
import { INTAKE_ROOM_KINDS } from '../../shared/intake-types'
import type { ConnectorRunResult } from './connector-process'

/** Contract versions this build understands; anything else fails the round rather than guessing. */
export const SUPPORTED_CONNECTOR_CONTRACT_VERSIONS: readonly unknown[] = [1]

export const CONNECTOR_EXCLUDED_REASONS = [
  'ack-only',
  'not-for-me',
  'no-candidate',
  'no-evidence',
  'excluded-room'
] as const

const ConnectorOrigin = z.object({
  source: z.string().min(1),
  roomRef: z.string().min(1),
  roomLabel: z.string().default(''),
  roomKind: z.enum(INTAKE_ROOM_KINDS),
  sender: z.string().default(''),
  at: z.string().min(1).optional(),
  refs: z.array(z.string()).default([]),
  excerpt: z.string().default('')
})

export const ConnectorCandidate = z.object({
  id: z.string().min(1),
  kind: z.enum(['work', 'item']),
  title: z.string().trim().min(1),
  due: z
    .object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      time: z
        .string()
        .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
        .optional(),
      phrase: z.string()
    })
    .optional(),
  origin: ConnectorOrigin,
  // Why: README says an unstated confidence reads as low; never promote an unknown value.
  confidence: z.enum(['high', 'medium', 'low']).catch('low'),
  relatedIds: z.array(z.string()).optional()
})
export type ConnectorCandidate = z.infer<typeof ConnectorCandidate>

export const ConnectorExcluded = z.object({
  id: z.string().min(1).optional(),
  reason: z.enum(CONNECTOR_EXCLUDED_REASONS),
  title: z.string().optional(),
  origin: ConnectorOrigin
})
export type ConnectorExcluded = z.infer<typeof ConnectorExcluded>

// Why: rows stay unknown here so one malformed candidate is reported, not fatal to the round.
const ConnectorPullReport = z.object({
  // Why: zod 4 treats an unknown key as required; a missing version must reach the contract check.
  contractVersion: z.unknown().optional(),
  round: z.string().optional(),
  read: z.object({ rooms: z.number(), mails: z.number() }),
  deferred: z.object({ rooms: z.number() }).optional(),
  candidates: z.array(z.unknown()),
  excluded: z.array(z.unknown()),
  errors: z
    .array(
      z.object({
        source: z.string().optional(),
        roomRef: z.string().optional(),
        roomLabel: z.string().optional(),
        kind: z.string().optional(),
        message: z.string()
      })
    )
    .optional(),
  cursor: z.string().min(1),
  usage: z.object({ costUsd: z.number().optional(), durationMs: z.number().optional() }).optional()
})
export type ConnectorPullReport = z.infer<typeof ConnectorPullReport>

const ConnectorStatusReport = z.object({
  contractVersion: z.unknown().optional(),
  state: z.enum(['authenticated', 'loggedout', 'unknown']),
  account: z.string().nullable().optional(),
  sessionRestored: z.boolean().optional(),
  sources: z.array(z.record(z.string(), z.unknown())).default([]),
  error: z.object({ kind: z.string(), message: z.string() }).optional()
})
export type ConnectorStatusReport = z.infer<typeof ConnectorStatusReport>

const ConnectorAckReport = z.object({
  acked: z.boolean(),
  advanced: z.array(z.unknown()).default([])
})

const ConnectorErrorBody = z.object({
  error: z.object({ kind: z.string(), message: z.string() })
})

export type ConnectorExitClass = 'ok' | 'partial' | 'auth-required' | 'usage' | 'failed'

/** 0 ok, 20 partial, 10 login needed, 2 bad invocation; 1, any other code, or a kill is a failure. */
const EXIT_CLASSES: Record<number, ConnectorExitClass> = {
  0: 'ok',
  20: 'partial',
  10: 'auth-required',
  2: 'usage'
}

export function classifyConnectorExit(exitCode: number | null): ConnectorExitClass {
  return exitCode === null ? 'failed' : (EXIT_CLASSES[exitCode] ?? 'failed')
}

export type ConnectorFailure = {
  ok: false
  exitCode: number | null
  exitClass: ConnectorExitClass
  errorKind: string
  message: string
}

export type ConnectorOutcome<T> = { ok: true; exitCode: number; value: T } | ConnectorFailure

function lastLine(text: string): string {
  return text.trim().split('\n').at(-1)?.trim() ?? ''
}

function failure(
  run: ConnectorRunResult,
  errorKind: string,
  message: string,
  exitClass: ConnectorExitClass = classifyConnectorExit(run.exitCode)
): ConnectorFailure {
  return { ok: false, exitCode: run.exitCode, exitClass, errorKind, message }
}

export function interpretConnectorRun<T>(
  run: ConnectorRunResult,
  schema: z.ZodType<T>,
  options: { acceptExitCodes: readonly number[]; requireContract: boolean }
): ConnectorOutcome<T> {
  if (run.spawnError) {
    return failure(run, 'spawn', run.spawnError)
  }
  if (run.timedOut) {
    const detail = lastLine(run.stderr)
    return failure(run, 'timeout', `connector did not finish in time${detail ? `: ${detail}` : ''}`)
  }
  let body: unknown
  try {
    body = JSON.parse(run.stdout.trim())
  } catch {
    const detail = lastLine(run.stderr)
    const exitClass = classifyConnectorExit(run.exitCode)
    // Why: exit 0 with unreadable stdout is still a failed round, but a 10 keeps meaning "log in".
    return failure(
      run,
      'invalid-output',
      `connector stdout is not JSON${detail ? ` (${detail})` : ''}`,
      exitClass === 'ok' || exitClass === 'partial' ? 'failed' : exitClass
    )
  }
  const error = ConnectorErrorBody.safeParse(body)
  // Why: `status` reports loggedout/unknown as a state object that also carries `error`.
  if (error.success && !(body && typeof body === 'object' && 'state' in body)) {
    return failure(run, error.data.error.kind, error.data.error.message)
  }
  if (run.exitCode === null || !options.acceptExitCodes.includes(run.exitCode)) {
    return failure(run, 'unexpected-exit', `connector exited with ${run.exitCode ?? 'no code'}`)
  }
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return failure(
      run,
      'invalid-output',
      `connector output does not match the contract: ${issue?.path.join('.') ?? ''} ${issue?.message ?? ''}`,
      'failed'
    )
  }
  if (options.requireContract) {
    const version = (parsed.data as { contractVersion?: unknown }).contractVersion
    if (!SUPPORTED_CONNECTOR_CONTRACT_VERSIONS.includes(version)) {
      return failure(
        run,
        'contract',
        `connector contractVersion ${JSON.stringify(version) ?? 'missing'} is not supported`,
        'failed'
      )
    }
  }
  return { ok: true, exitCode: run.exitCode, value: parsed.data }
}

export function interpretPullRun(run: ConnectorRunResult): ConnectorOutcome<ConnectorPullReport> {
  // Why: exit 1 may still carry a full report when no source finished; its rows are worth keeping.
  return interpretConnectorRun(run, ConnectorPullReport, {
    acceptExitCodes: [0, 1, 20],
    requireContract: true
  })
}

/** Sent with exit 1 when another portal-connector command holds the connector's lock; nothing ran. */
export const CONNECTOR_BUSY_ERROR_KIND = 'busy'

// Why: a busy connector or a probe cut off at its time limit says nothing about the session.
const STATUS_UNKNOWN_ERROR_KINDS = new Set([CONNECTOR_BUSY_ERROR_KIND, 'timeout'])

// Why: `status` reports loggedout (10) and unknown (1) as state objects, and 20 when one source failed.
export function interpretStatusRun(
  run: ConnectorRunResult
): ConnectorOutcome<ConnectorStatusReport> {
  const outcome = interpretConnectorRun(run, ConnectorStatusReport, {
    acceptExitCodes: [0, 1, 10, 20],
    requireContract: true
  })
  if (outcome.ok || !STATUS_UNKNOWN_ERROR_KINDS.has(outcome.errorKind)) {
    return outcome
  }
  return {
    ok: true,
    exitCode: 1,
    value: {
      state: 'unknown',
      sources: [],
      error: { kind: outcome.errorKind, message: outcome.message }
    }
  }
}

export function interpretAckRun(run: ConnectorRunResult): ConnectorOutcome<{ acked: boolean }> {
  return interpretConnectorRun(run, ConnectorAckReport, {
    acceptExitCodes: [0],
    requireContract: false
  })
}
