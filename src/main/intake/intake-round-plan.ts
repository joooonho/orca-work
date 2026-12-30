import { truncateIntakeExcerpt } from '../../shared/intake-provenance'
import { decideIntakeReview } from '../../shared/intake-review-policy'
import { isDismissedIntakeCandidate } from '../../shared/intake-state'
import { findIntakeDuplicates, type IntakeMatchTarget } from '../../shared/intake-title-match'
import type {
  IntakeCandidate,
  IntakeOrigin,
  IntakeState,
  IntakeUndatedItemPolicy
} from '../../shared/intake-types'
import type { ProjectGroup, ScheduleItem } from '../../shared/types'
import { ConnectorCandidate, ConnectorExcluded, type ConnectorPullReport } from './connector-output'
import {
  findEvidenceDuplicate,
  isIntakeSibling,
  isSameIntakeEvidence,
  type IntakeSiblingSubject
} from './intake-evidence-match'

export type IntakeRoundPlanInput = {
  roundId: string
  connectorId: string
  now: number
  state: IntakeState
  report: Pick<ConnectorPullReport, 'candidates' | 'excluded'>
  /** Works only (isWorkGroup), for the title and date comparison. */
  works: readonly Pick<ProjectGroup, 'id' | 'name' | 'dueDate'>[]
  scheduleItems: readonly Pick<ScheduleItem, 'id' | 'title' | 'date' | 'time'>[]
  undatedItem: IntakeUndatedItemPolicy
}

export type IntakeRoundPlan = {
  add: IntakeCandidate[]
  /** Stored excluded rows whose evidence now came back as a real candidate. */
  removeIds: string[]
  /** Rows the connector sent that do not match the contract. */
  malformed: string[]
  counts: { candidates: number; excluded: number; registered: number; pending: number }
}

function toOrigin(origin: ConnectorCandidate['origin'], connectorId: string): IntakeOrigin {
  return {
    connectorId,
    source: origin.source,
    roomRef: origin.roomRef,
    roomLabel: origin.roomLabel,
    roomKind: origin.roomKind,
    sender: origin.sender,
    ...(origin.at ? { at: origin.at } : {}),
    refs: origin.refs,
    excerpt: truncateIntakeExcerpt(origin.excerpt)
  }
}

function matchTargets(
  input: IntakeRoundPlanInput,
  rows: readonly IntakeCandidate[],
  subject: IntakeSiblingSubject
): IntakeMatchTarget[] {
  return [
    ...input.works.map((work) => ({
      kind: 'work' as const,
      id: work.id,
      title: work.name,
      ...(work.dueDate ? { date: work.dueDate } : {})
    })),
    ...input.scheduleItems.map((item) => ({
      kind: 'schedule-item' as const,
      id: item.id,
      title: item.title,
      date: item.date,
      ...(item.time ? { time: item.time } : {})
    })),
    ...rows
      .filter(
        (row) => row.state === 'pending' && row.kind !== 'none' && !isIntakeSibling(subject, row)
      )
      .map((row) => ({
        kind: 'candidate' as const,
        id: row.id,
        title: row.title,
        ...(row.due ? { date: row.due.date, ...(row.due.time ? { time: row.due.time } : {}) } : {})
      }))
  ]
}

function planCandidate(
  input: IntakeRoundPlanInput,
  raw: ConnectorCandidate,
  rows: readonly IntakeCandidate[]
): IntakeCandidate {
  const origin = toOrigin(raw.origin, input.connectorId)
  const base = {
    id: raw.id,
    roundId: input.roundId,
    kind: raw.kind,
    title: raw.title,
    ...(raw.due ? { due: raw.due } : {}),
    origin,
    confidence: raw.confidence,
    ...(raw.relatedIds?.length ? { relatedIds: raw.relatedIds } : {}),
    createdAt: input.now,
    updatedAt: input.now
  }
  if (isDismissedIntakeCandidate(input.state, { origin })) {
    return { ...base, reviewReasons: [], state: 'excluded', excludedReason: 'dismissed-before' }
  }
  // Why: a missed ack or a partly advanced cursor resends the same messages under a new id in a later round.
  const sameEvidence = findEvidenceDuplicate(base, rows, input)
  const [byTitle] = sameEvidence
    ? []
    : findIntakeDuplicates(
        { title: raw.title, date: raw.due?.date, time: raw.due?.time },
        matchTargets(input, rows, base)
      )
  const duplicate = sameEvidence
    ? {
        target: { kind: sameEvidence.kind, id: sameEvidence.id, title: sameEvidence.title },
        basis: 'evidence' as const
      }
    : byTitle
  // Why: D2 fixes this round at confirm-all, so nothing registers without a person.
  const decision = decideIntakeReview(
    { kind: raw.kind, due: raw.due, confidence: raw.confidence, origin, isDuplicate: !!duplicate },
    { level: 'confirm-all', autoRegisterRoomRefs: [], undatedItem: input.undatedItem }
  )
  return {
    ...base,
    reviewReasons: decision.reviewReasons,
    ...(duplicate
      ? {
          duplicateOf: {
            kind: duplicate.target.kind,
            id: duplicate.target.id,
            title: duplicate.target.title,
            basis: duplicate.basis
          }
        }
      : {}),
    ...(decision.action === 'exclude'
      ? { state: 'excluded' as const, excludedReason: decision.excludedReason }
      : { state: 'pending' as const })
  }
}

export function planIntakeRound(input: IntakeRoundPlanInput): IntakeRoundPlan {
  const rows = [...input.state.candidates]
  const add: IntakeCandidate[] = []
  const removeIds = new Set<string>()
  const malformed: string[] = []
  const known = new Set(rows.map((row) => row.id))
  let candidateCount = 0
  let excludedCount = 0

  for (const entry of input.report.candidates) {
    const parsed = ConnectorCandidate.safeParse(entry)
    if (!parsed.success) {
      malformed.push(
        `malformed candidate ${JSON.stringify((entry as { id?: unknown })?.id ?? null)}`
      )
      continue
    }
    candidateCount += 1
    if (known.has(parsed.data.id)) {
      continue
    }
    const candidate = planCandidate(input, parsed.data, [...rows, ...add])
    for (const row of rows) {
      if (row.kind === 'none' && row.state === 'excluded' && isSameIntakeEvidence(row, candidate)) {
        removeIds.add(row.id)
      }
    }
    known.add(candidate.id)
    add.push(candidate)
  }

  for (const entry of input.report.excluded) {
    const parsed = ConnectorExcluded.safeParse(entry)
    if (!parsed.success) {
      malformed.push('malformed excluded row')
      continue
    }
    excludedCount += 1
    const { id } = parsed.data
    // Why: an excluded room has no evidence id; it is counted in the round, not stored per round.
    if (!id || known.has(id)) {
      continue
    }
    const row: IntakeCandidate = {
      id,
      roundId: input.roundId,
      kind: 'none',
      title: parsed.data.title ?? '',
      origin: toOrigin(parsed.data.origin, input.connectorId),
      confidence: 'low',
      reviewReasons: [],
      state: 'excluded',
      excludedReason: parsed.data.reason,
      createdAt: input.now,
      updatedAt: input.now
    }
    const stored = [...rows.filter((candidate) => !removeIds.has(candidate.id)), ...add]
    if (stored.some((candidate) => isSameIntakeEvidence(candidate, row))) {
      continue
    }
    known.add(id)
    add.push(row)
  }

  return {
    add,
    removeIds: [...removeIds],
    malformed,
    counts: {
      candidates: candidateCount,
      excluded:
        excludedCount + add.filter((row) => row.kind !== 'none' && row.state === 'excluded').length,
      registered: 0,
      pending: add.filter((row) => row.state === 'pending').length
    }
  }
}
