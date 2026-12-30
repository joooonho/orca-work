import type { IntakeCandidate, IntakeDuplicateOf } from '../../shared/intake-types'
import type { ProjectGroup, ScheduleItem } from '../../shared/types'

type Evidence = Pick<IntakeCandidate, 'id' | 'origin'>

export function intakeIdBody(id: string): string {
  const hash = id.indexOf('#')
  return hash === -1 ? id : id.slice(0, hash)
}

/** Why not ids alone: the same messages come back as `X#item0`, then `X#excluded`, or with one more message. */
export function isSameIntakeEvidence(left: Evidence, right: Evidence): boolean {
  if (intakeIdBody(left.id) === intakeIdBody(right.id)) {
    return true
  }
  const a = left.origin
  const b = right.origin
  if (a.connectorId !== b.connectorId || a.source !== b.source || a.roomRef !== b.roomRef) {
    return false
  }
  const refs = new Set(a.refs)
  return b.refs.some((ref) => refs.has(ref))
}

export type IntakeSiblingSubject = Pick<IntakeCandidate, 'id' | 'roundId' | 'relatedIds'>

// Why: a Work and the item judged from the same batch are siblings, not duplicates.
export function isIntakeSibling(subject: IntakeSiblingSubject, row: IntakeSiblingSubject): boolean {
  return (
    (subject.relatedIds?.includes(row.id) ?? false) ||
    (row.relatedIds?.includes(subject.id) ?? false) ||
    (row.roundId === subject.roundId && intakeIdBody(row.id) === intakeIdBody(subject.id))
  )
}

export type IntakeEvidenceTargets = {
  works: readonly Pick<ProjectGroup, 'id' | 'name'>[]
  scheduleItems: readonly Pick<ScheduleItem, 'id' | 'title'>[]
}

function registeredTarget(
  targets: IntakeEvidenceTargets,
  row: IntakeCandidate
): IntakeDuplicateOf | null {
  if ((row.state !== 'registered' && row.state !== 'attached') || !row.result) {
    return null
  }
  const { id, kind } = row.result
  if (kind === 'schedule-item') {
    const item = targets.scheduleItems.find((entry) => entry.id === id)
    return item ? { kind: 'schedule-item', id, title: item.title, basis: 'evidence' } : null
  }
  const work = targets.works.find((entry) => entry.id === id)
  return work ? { kind: 'work', id, title: work.name, basis: 'evidence' } : null
}

/** A stored row judged from the same messages; why registered rows first: an attach then defaults to that Work (R4-1). */
export function findEvidenceDuplicate(
  subject: Evidence & IntakeSiblingSubject,
  rows: readonly IntakeCandidate[],
  targets: IntakeEvidenceTargets
): IntakeDuplicateOf | null {
  const same = rows.filter(
    (row) =>
      row.id !== subject.id &&
      row.kind !== 'none' &&
      !isIntakeSibling(subject, row) &&
      isSameIntakeEvidence(row, subject)
  )
  const registered = same
    .map((row) => registeredTarget(targets, row))
    .filter((target): target is IntakeDuplicateOf => target !== null)
  const first = same[0]
  return (
    registered.find((target) => target.kind === 'work') ??
    registered[0] ??
    (first ? { kind: 'candidate', id: first.id, title: first.title, basis: 'evidence' } : null)
  )
}
