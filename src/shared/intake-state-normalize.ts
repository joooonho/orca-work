import { normalizeIntakeOrigin } from './intake-provenance'
import { createEmptyIntakeState, pruneIntakeState } from './intake-state'
import {
  INTAKE_CANDIDATE_KINDS,
  INTAKE_CANDIDATE_STATES,
  INTAKE_CONFIDENCE_LEVELS,
  INTAKE_DUPLICATE_BASES,
  INTAKE_DUPLICATE_TARGET_KINDS,
  INTAKE_EXCLUDED_REASONS,
  INTAKE_RESULT_KINDS,
  INTAKE_REVIEW_REASONS,
  INTAKE_ROUND_OUTCOMES,
  INTAKE_ROUND_SOURCES,
  type IntakeCandidate,
  type IntakeDue,
  type IntakeRound,
  type IntakeState
} from './intake-types'
import { normalizeWorkDate } from './project-groups'
import { normalizeScheduleTime } from './schedule-items'

type Raw = Record<string, unknown>

function asRecord(value: unknown): Raw | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : undefined
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function oneOf<T extends string>(values: readonly T[], value: unknown): T | undefined {
  return values.find((entry) => entry === value)
}

function normalizeDue(value: unknown): IntakeDue | undefined {
  const raw = asRecord(value)
  const date = normalizeWorkDate(raw?.date)
  if (!raw || !date) {
    return undefined
  }
  const time = normalizeScheduleTime(raw.time)
  return {
    date,
    ...(time ? { time } : {}),
    phrase: typeof raw.phrase === 'string' ? raw.phrase : ''
  }
}

function normalizeCandidate(value: unknown): IntakeCandidate | undefined {
  const raw = asRecord(value)
  const origin = normalizeIntakeOrigin(raw?.origin)
  const kind = oneOf(INTAKE_CANDIDATE_KINDS, raw?.kind)
  const confidence = oneOf(INTAKE_CONFIDENCE_LEVELS, raw?.confidence)
  const state = oneOf(INTAKE_CANDIDATE_STATES, raw?.state)
  if (
    !raw ||
    !origin ||
    !kind ||
    !confidence ||
    !state ||
    !isNonEmptyString(raw.id) ||
    !isNonEmptyString(raw.roundId) ||
    typeof raw.title !== 'string' ||
    // Why: an excluded row the connector made no candidate from may carry no title.
    (kind !== 'none' && !raw.title) ||
    !isFiniteNumber(raw.createdAt) ||
    !isFiniteNumber(raw.updatedAt)
  ) {
    return undefined
  }
  const due = normalizeDue(raw.due)
  const relatedIds = Array.isArray(raw.relatedIds) ? raw.relatedIds.filter(isNonEmptyString) : []
  const duplicate = asRecord(raw.duplicateOf)
  const duplicateKind = oneOf(INTAKE_DUPLICATE_TARGET_KINDS, duplicate?.kind)
  const duplicateBasis = oneOf(INTAKE_DUPLICATE_BASES, duplicate?.basis)
  const excludedReason = oneOf(INTAKE_EXCLUDED_REASONS, raw.excludedReason)
  const result = asRecord(raw.result)
  const resultKind = oneOf(INTAKE_RESULT_KINDS, result?.kind)
  return {
    id: raw.id,
    roundId: raw.roundId,
    kind,
    title: raw.title,
    ...(due ? { due } : {}),
    origin,
    confidence,
    ...(relatedIds.length > 0 ? { relatedIds } : {}),
    reviewReasons: Array.isArray(raw.reviewReasons)
      ? INTAKE_REVIEW_REASONS.filter((reason) => (raw.reviewReasons as unknown[]).includes(reason))
      : [],
    ...(duplicate && duplicateKind && duplicateBasis && isNonEmptyString(duplicate.id)
      ? {
          duplicateOf: {
            kind: duplicateKind,
            id: duplicate.id,
            title: typeof duplicate.title === 'string' ? duplicate.title : '',
            basis: duplicateBasis
          }
        }
      : {}),
    ...(excludedReason ? { excludedReason } : {}),
    state,
    ...(result && resultKind && isNonEmptyString(result.id)
      ? { result: { kind: resultKind, id: result.id } }
      : {}),
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt
  }
}

function normalizeCount(value: unknown): number {
  return isFiniteNumber(value) && value >= 0 ? value : 0
}

function normalizeRound(value: unknown): IntakeRound | undefined {
  const raw = asRecord(value)
  const outcome = oneOf(INTAKE_ROUND_OUTCOMES, raw?.outcome)
  const trigger =
    raw?.trigger === 'scheduled' || raw?.trigger === 'manual' ? raw.trigger : undefined
  if (
    !raw ||
    !outcome ||
    !trigger ||
    !isNonEmptyString(raw.id) ||
    !isNonEmptyString(raw.connectorId) ||
    !isFiniteNumber(raw.startedAt)
  ) {
    return undefined
  }
  const read = asRecord(raw.read)
  const counts = asRecord(raw.counts)
  const errors = Array.isArray(raw.errors)
    ? raw.errors.flatMap((entry) => {
        const error = asRecord(entry)
        if (!error || typeof error.message !== 'string') {
          return []
        }
        return [
          {
            ...(typeof error.roomLabel === 'string' ? { roomLabel: error.roomLabel } : {}),
            ...(typeof error.kind === 'string' ? { kind: error.kind } : {}),
            message: error.message
          }
        ]
      })
    : []
  const source = oneOf(INTAKE_ROUND_SOURCES, raw.source)
  return {
    id: raw.id,
    connectorId: raw.connectorId,
    trigger,
    ...(source ? { source } : {}),
    startedAt: raw.startedAt,
    ...(isFiniteNumber(raw.finishedAt) ? { finishedAt: raw.finishedAt } : {}),
    outcome,
    ...(isFiniteNumber(raw.exitCode)
      ? { exitCode: raw.exitCode }
      : raw.exitCode === null
        ? { exitCode: null }
        : {}),
    ...(typeof raw.acked === 'boolean' ? { acked: raw.acked } : {}),
    read: { rooms: normalizeCount(read?.rooms), mails: normalizeCount(read?.mails) },
    ...(isFiniteNumber(raw.deferredRooms)
      ? { deferredRooms: normalizeCount(raw.deferredRooms) }
      : {}),
    counts: {
      candidates: normalizeCount(counts?.candidates),
      excluded: normalizeCount(counts?.excluded),
      registered: normalizeCount(counts?.registered),
      pending: normalizeCount(counts?.pending)
    },
    ...(errors.length > 0 ? { errors } : {}),
    ...(isFiniteNumber(raw.costUsd) ? { costUsd: raw.costUsd } : {})
  }
}

/** Load-time rebuild of the `intake` key: drops malformed rows, repeated ids, and anything past retention. */
export function normalizeIntakeState(value: unknown, now: number): IntakeState {
  const raw = asRecord(value)
  if (!raw) {
    return createEmptyIntakeState()
  }
  const seen = new Set<string>()
  const candidates: IntakeCandidate[] = []
  for (const entry of Array.isArray(raw.candidates) ? raw.candidates : []) {
    const candidate = normalizeCandidate(entry)
    if (candidate && !seen.has(candidate.id)) {
      seen.add(candidate.id)
      candidates.push(candidate)
    }
  }
  const rounds = (Array.isArray(raw.rounds) ? raw.rounds : [])
    .map(normalizeRound)
    .filter((round): round is IntakeRound => round !== undefined)
  const refs = Array.isArray(raw.dismissedRefs) ? raw.dismissedRefs.filter(isNonEmptyString) : []
  // Why: keep each key at its last position, since the newest end survives the cap.
  const lastIndexByRef = new Map(refs.map((key, index) => [key, index]))
  const dismissedRefs = refs.filter((key, index) => lastIndexByRef.get(key) === index)
  return pruneIntakeState({ candidates, rounds, dismissedRefs }, now)
}
