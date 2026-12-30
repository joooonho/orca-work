import type { IntakeAcceptRequest } from '../../../../shared/intake-hub-types'
import type { IntakeCandidate, IntakeCandidateState } from '../../../../shared/intake-types'

export type IntakeAcceptKind = NonNullable<IntakeAcceptRequest['as']>

export type IntakeCandidateDraft = {
  as: IntakeAcceptKind
  title: string
  /** `YYYY-MM-DD`, or '' for none. */
  date: string
  /** `HH:mm`, or '' for an all-day item. */
  time: string
  /** Attach target. */
  workId: string | null
}

const ACCEPTABLE_STATES = new Set<IntakeCandidateState>(['pending', 'reverted', 'excluded'])
const DISMISSABLE_STATES = new Set<IntakeCandidateState>(['pending', 'reverted', 'excluded'])

/** Mirrors main's accept guard so the editor shows only where accept can succeed. */
export function canAcceptCandidate(candidate: IntakeCandidate): boolean {
  return ACCEPTABLE_STATES.has(candidate.state) && candidate.kind !== 'none'
}

export function canDismissCandidate(candidate: IntakeCandidate): boolean {
  return DISMISSABLE_STATES.has(candidate.state)
}

/** A duplicate of a Work defaults the attach target to that Work (R4-1). */
export function initialDraft(candidate: IntakeCandidate): IntakeCandidateDraft {
  return {
    as: candidate.kind === 'item' ? 'item' : 'work',
    title: candidate.title,
    date: candidate.due?.date ?? '',
    time: candidate.due?.time ?? '',
    workId: candidate.duplicateOf?.kind === 'work' ? candidate.duplicateOf.id : null
  }
}

export type DraftProblem = 'title-missing' | 'date-missing' | 'work-missing' | 'folder-rule-missing'

export function draftProblem(
  draft: IntakeCandidateDraft,
  folderRuleMissing: boolean
): DraftProblem | null {
  switch (draft.as) {
    case 'work':
      if (!draft.title.trim()) {
        return 'title-missing'
      }
      return folderRuleMissing ? 'folder-rule-missing' : null
    case 'item':
      if (!draft.title.trim()) {
        return 'title-missing'
      }
      return /^\d{4}-\d{2}-\d{2}$/.test(draft.date) ? null : 'date-missing'
    case 'attach':
      return draft.workId ? null : 'work-missing'
  }
}

/** An emptied date is sent as null so main drops the date the connector found. */
export function buildAcceptRequest(
  candidate: IntakeCandidate,
  draft: IntakeCandidateDraft
): IntakeAcceptRequest {
  const title = draft.title.trim()
  switch (draft.as) {
    case 'work':
      return { candidateId: candidate.id, as: 'work', title, date: draft.date || null }
    case 'item':
      return {
        candidateId: candidate.id,
        as: 'item',
        title,
        date: draft.date,
        ...(draft.time ? { time: draft.time } : {})
      }
    case 'attach':
      return {
        candidateId: candidate.id,
        as: 'attach',
        ...(title ? { title } : {}),
        ...(draft.workId ? { workId: draft.workId } : {})
      }
  }
}

/** The span of the excerpt that holds the phrase the due date came from, when the phrase is quoted verbatim. */
export function duePhraseSpan(candidate: IntakeCandidate): { start: number; end: number } | null {
  const phrase = candidate.due?.phrase?.trim()
  if (!phrase) {
    return null
  }
  const start = candidate.origin.excerpt.indexOf(phrase)
  return start < 0 ? null : { start, end: start + phrase.length }
}
