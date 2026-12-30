import type { IntakeCandidate, IntakeOrigin, IntakeRound, IntakeState } from './intake-types'

/** Handled candidates are kept this long after their last change (§5-1). */
export const INTAKE_RESOLVED_CANDIDATE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000
/** Caps how many dismissed message refs are remembered. */
export const INTAKE_MAX_DISMISSED_REFS = 2000
export const INTAKE_MAX_ROUNDS = 50

export function createEmptyIntakeState(): IntakeState {
  return { candidates: [], rounds: [], dismissedRefs: [] }
}

// Why: each part is encoded so opaque refs containing `:` cannot collide.
export function intakeRefKey(
  origin: Pick<IntakeOrigin, 'connectorId' | 'source' | 'roomRef'>,
  ref: string
): string {
  return [origin.connectorId, origin.source, origin.roomRef, ref].map(encodeURIComponent).join(':')
}

/** Adds candidates whose id is new; a repeated id (a round re-sent after a missed ack) keeps the stored one. */
export function addIntakeCandidates(
  state: IntakeState,
  incoming: readonly IntakeCandidate[]
): { state: IntakeState; added: IntakeCandidate[] } {
  const seen = new Set(state.candidates.map((candidate) => candidate.id))
  const added: IntakeCandidate[] = []
  for (const candidate of incoming) {
    if (!seen.has(candidate.id)) {
      seen.add(candidate.id)
      added.push(candidate)
    }
  }
  return {
    state: added.length > 0 ? { ...state, candidates: [...state.candidates, ...added] } : state,
    added
  }
}

/** Drops rows a later judgement superseded (an excluded row replaced by a real candidate). */
export function removeIntakeCandidates(state: IntakeState, ids: readonly string[]): IntakeState {
  if (ids.length === 0) {
    return state
  }
  const removed = new Set(ids)
  return {
    ...state,
    candidates: state.candidates.filter((candidate) => !removed.has(candidate.id))
  }
}

export type IntakeCandidateChanges = Partial<
  Pick<
    IntakeCandidate,
    'state' | 'result' | 'title' | 'due' | 'reviewReasons' | 'duplicateOf' | 'excludedReason'
  >
>

export function updateIntakeCandidate(
  state: IntakeState,
  candidateId: string,
  changes: IntakeCandidateChanges,
  now: number
): { state: IntakeState; candidate: IntakeCandidate | null } {
  const index = state.candidates.findIndex((candidate) => candidate.id === candidateId)
  if (index === -1) {
    return { state, candidate: null }
  }
  const candidate = { ...state.candidates[index], ...changes, updatedAt: now }
  // Why: `result: undefined` means "clear it"; a lingering undefined key reads as still set.
  for (const key of Object.keys(changes) as (keyof IntakeCandidateChanges)[]) {
    if (changes[key] === undefined) {
      delete candidate[key]
    }
  }
  const candidates = [...state.candidates]
  candidates[index] = candidate
  return { state: { ...state, candidates }, candidate }
}

/** Upserts by id: a round is written when it starts and again when it finishes. */
export function recordIntakeRound(state: IntakeState, round: IntakeRound): IntakeState {
  const rounds = state.rounds.filter((entry) => entry.id !== round.id)
  rounds.push(round)
  return { ...state, rounds }
}

/** A re-dismissed key moves to the newest end so the cap evicts the stalest evidence first. */
export function addDismissedIntakeRefs(state: IntakeState, keys: readonly string[]): IntakeState {
  if (keys.length === 0) {
    return state
  }
  const incoming = new Set(keys)
  return {
    ...state,
    dismissedRefs: [...state.dismissedRefs.filter((key) => !incoming.has(key)), ...incoming]
  }
}

/** Why all refs: a batch that adds a new message may hold a new request, so it is judged again. */
export function isDismissedIntakeCandidate(
  state: Pick<IntakeState, 'dismissedRefs'>,
  candidate: Pick<IntakeCandidate, 'origin'>
): boolean {
  const { refs } = candidate.origin
  if (refs.length === 0) {
    return false
  }
  const dismissed = new Set(state.dismissedRefs)
  return refs.every((ref) => dismissed.has(intakeRefKey(candidate.origin, ref)))
}

/** §5-1 retention; pending candidates are the open review queue and never expire. */
export function pruneIntakeState(state: IntakeState, now: number): IntakeState {
  const cutoff = now - INTAKE_RESOLVED_CANDIDATE_RETENTION_MS
  const candidates = state.candidates.filter(
    (candidate) => candidate.state === 'pending' || candidate.updatedAt > cutoff
  )
  // Why: stable sort keeps insertion order for rounds that started in the same millisecond.
  const rounds = [...state.rounds]
    .sort((left, right) => left.startedAt - right.startedAt)
    .slice(-INTAKE_MAX_ROUNDS)
  const dismissedRefs = state.dismissedRefs.slice(-INTAKE_MAX_DISMISSED_REFS)
  const unchanged =
    candidates.length === state.candidates.length &&
    rounds.length === state.rounds.length &&
    rounds.every((round, index) => round === state.rounds[index]) &&
    dismissedRefs.length === state.dismissedRefs.length
  return unchanged ? state : { candidates, rounds, dismissedRefs }
}
