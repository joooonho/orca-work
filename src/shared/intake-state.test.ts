import { describe, expect, it } from 'vitest'
import {
  addDismissedIntakeRefs,
  addIntakeCandidates,
  createEmptyIntakeState,
  INTAKE_MAX_DISMISSED_REFS,
  INTAKE_MAX_ROUNDS,
  INTAKE_RESOLVED_CANDIDATE_RETENTION_MS,
  intakeRefKey,
  isDismissedIntakeCandidate,
  pruneIntakeState,
  recordIntakeRound,
  updateIntakeCandidate
} from './intake-state'
import { normalizeIntakeState } from './intake-state-normalize'
import type { IntakeCandidate, IntakeRound, IntakeState } from './intake-types'

const NOW = Date.UTC(2026, 8, 30, 3, 0, 0)
const DAY_MS = 24 * 60 * 60 * 1000

function candidate(id: string, overrides: Partial<IntakeCandidate> = {}): IntakeCandidate {
  return {
    id,
    roundId: 'round-1',
    kind: 'work',
    title: `후보 ${id}`,
    origin: {
      connectorId: 'portal-connector',
      source: 'messenger',
      roomRef: 'direct-2291',
      roomLabel: '김민수',
      roomKind: 'direct',
      sender: '김민수',
      at: '2026-09-28T11:40:12+09:00',
      refs: [`${id}-a`, `${id}-b`],
      excerpt: '원문'
    },
    confidence: 'high',
    reviewReasons: [],
    state: 'pending',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides
  }
}

function round(index: number): IntakeRound {
  return {
    id: `round-${index}`,
    connectorId: 'portal-connector',
    trigger: 'scheduled',
    startedAt: NOW + index,
    outcome: 'ok',
    read: { rooms: 5, mails: 8 },
    counts: { candidates: 1, excluded: 0, registered: 0, pending: 1 }
  }
}

function withCandidates(...candidates: IntakeCandidate[]): IntakeState {
  return { ...createEmptyIntakeState(), candidates }
}

describe('addIntakeCandidates', () => {
  it('stores a candidate id only once, across rounds and within one batch', () => {
    const first = addIntakeCandidates(createEmptyIntakeState(), [candidate('a')])
    const second = addIntakeCandidates(first.state, [
      candidate('a', { title: '다시 온 후보' }),
      candidate('b'),
      candidate('b')
    ])

    expect(second.added.map((entry) => entry.id)).toEqual(['b'])
    expect(second.state.candidates.map((entry) => [entry.id, entry.title])).toEqual([
      ['a', '후보 a'],
      ['b', '후보 b']
    ])
  })

  it('returns the same state object when nothing is new', () => {
    const state = withCandidates(candidate('a'))
    expect(addIntakeCandidates(state, [candidate('a')]).state).toBe(state)
  })
})

describe('updateIntakeCandidate', () => {
  it('stamps the change time the retention clock counts from', () => {
    const { state, candidate: updated } = updateIntakeCandidate(
      withCandidates(candidate('a')),
      'a',
      { state: 'registered', result: { kind: 'work', id: 'work-1' } },
      NOW + DAY_MS
    )
    expect(updated).toMatchObject({ state: 'registered', updatedAt: NOW + DAY_MS })
    expect(state.candidates[0]).toBe(updated)
  })

  it('reports a missing candidate', () => {
    expect(updateIntakeCandidate(createEmptyIntakeState(), 'x', {}, NOW).candidate).toBeNull()
  })
})

describe('pruneIntakeState', () => {
  it('drops a handled candidate 30 days after its last change', () => {
    const cutoff = NOW - INTAKE_RESOLVED_CANDIDATE_RETENTION_MS
    const state = withCandidates(
      candidate('kept', { state: 'registered', updatedAt: cutoff + 1 }),
      candidate('expired', { state: 'dismissed', updatedAt: cutoff }),
      candidate('excluded', { state: 'excluded', updatedAt: cutoff - DAY_MS })
    )
    expect(pruneIntakeState(state, NOW).candidates.map((entry) => entry.id)).toEqual(['kept'])
  })

  it('never drops a pending candidate, however old', () => {
    const state = withCandidates(candidate('old', { updatedAt: NOW - 365 * DAY_MS }))
    expect(pruneIntakeState(state, NOW)).toBe(state)
  })

  it('keeps only the newest 50 rounds', () => {
    const rounds = Array.from({ length: INTAKE_MAX_ROUNDS + 3 }, (_, index) => round(index))
    const pruned = pruneIntakeState(
      { ...createEmptyIntakeState(), rounds: rounds.toReversed() },
      NOW
    )
    expect(pruned.rounds).toHaveLength(50)
    expect(pruned.rounds[0].id).toBe('round-3')
    expect(pruned.rounds.at(-1)?.id).toBe('round-52')
  })

  it('keeps only the newest 2,000 dismissed refs', () => {
    const dismissedRefs = Array.from({ length: INTAKE_MAX_DISMISSED_REFS + 5 }, (_, i) => `r${i}`)
    const pruned = pruneIntakeState({ ...createEmptyIntakeState(), dismissedRefs }, NOW)
    expect(pruned.dismissedRefs).toHaveLength(2000)
    expect(pruned.dismissedRefs[0]).toBe('r5')
    expect(pruned.dismissedRefs.at(-1)).toBe('r2004')
  })
})

describe('recordIntakeRound', () => {
  it('replaces a round with the same id instead of adding it twice', () => {
    const started = recordIntakeRound(createEmptyIntakeState(), round(1))
    const finished = recordIntakeRound(started, { ...round(1), finishedAt: NOW + 10 })
    expect(finished.rounds).toEqual([{ ...round(1), finishedAt: NOW + 10 }])
  })
})

describe('dismissed evidence', () => {
  it('moves a re-dismissed key to the newest end', () => {
    const state = addDismissedIntakeRefs(
      { ...createEmptyIntakeState(), dismissedRefs: ['k1', 'k2'] },
      ['k1', 'k3']
    )
    expect(state.dismissedRefs).toEqual(['k2', 'k1', 'k3'])
  })

  it('skips a candidate only when every evidence message was dismissed', () => {
    const dismissedOne = candidate('a')
    const keys = dismissedOne.origin.refs.map((ref) => intakeRefKey(dismissedOne.origin, ref))
    const state = addDismissedIntakeRefs(createEmptyIntakeState(), keys)

    expect(isDismissedIntakeCandidate(state, dismissedOne)).toBe(true)
    const withNewMessage = candidate('a', {
      origin: { ...dismissedOne.origin, refs: [...dismissedOne.origin.refs, 'a-c'] }
    })
    expect(isDismissedIntakeCandidate(state, withNewMessage)).toBe(false)
  })

  it('does not let a ref from another room collide', () => {
    const origin = candidate('a').origin
    expect(intakeRefKey(origin, '1')).not.toBe(intakeRefKey({ ...origin, roomRef: 'group-7' }, '1'))
    expect(intakeRefKey({ ...origin, roomRef: 'a:b' }, 'c')).not.toBe(
      intakeRefKey({ ...origin, roomRef: 'a' }, 'b:c')
    )
  })
})

describe('normalizeIntakeState', () => {
  it('reads a missing or malformed key as empty', () => {
    expect(normalizeIntakeState(undefined, NOW)).toEqual(createEmptyIntakeState())
    expect(normalizeIntakeState('intake', NOW)).toEqual(createEmptyIntakeState())
  })

  it('drops malformed rows and repeated candidate ids, keeping the first', () => {
    const state = normalizeIntakeState(
      {
        candidates: [
          candidate('a'),
          candidate('a', { title: 'duplicate' }),
          { ...candidate('b'), state: 'archived' },
          { ...candidate('c'), origin: { connectorId: 'portal-connector' } }
        ],
        rounds: [round(1), { id: 'round-x' }],
        dismissedRefs: ['k1', 7, '', 'k2', 'k1']
      },
      NOW
    )
    expect(state.candidates.map((entry) => [entry.id, entry.title])).toEqual([['a', '후보 a']])
    expect(state.rounds).toEqual([round(1)])
    expect(state.dismissedRefs).toEqual(['k2', 'k1'])
  })

  it('keeps a round limited to one source, and reads an older round without one as both', () => {
    const scoped: IntakeRound = { ...round(2), source: 'mail' }
    const state = normalizeIntakeState(
      { rounds: [round(1), scoped, { ...round(3), source: 'jira' }] },
      NOW
    )
    expect(state.rounds).toEqual([round(1), scoped, round(3)])
    expect(state.rounds[0]).not.toHaveProperty('source')
  })

  it('round-trips a fully populated candidate', () => {
    const full = candidate('a', {
      kind: 'item',
      due: { date: '2026-10-02', time: '09:00', phrase: '10/2' },
      relatedIds: ['a#work'],
      reviewReasons: ['duplicate', 'low-confidence'],
      duplicateOf: { kind: 'work', id: 'work-1', title: '교체', basis: 'title' },
      state: 'attached',
      result: { kind: 'attached', id: 'work-1' },
      confidence: 'medium'
    })
    expect(normalizeIntakeState({ candidates: [full] }, NOW).candidates).toEqual([full])
  })

  it('keeps a duplicate found by evidence across a reload', () => {
    const flagged = candidate('b', {
      reviewReasons: ['duplicate'],
      duplicateOf: { kind: 'candidate', id: 'a#item0', title: '만료', basis: 'evidence' }
    })
    expect(normalizeIntakeState({ candidates: [flagged] }, NOW).candidates).toEqual([flagged])
  })

  it('applies retention while loading', () => {
    const expired = candidate('old', {
      state: 'registered',
      updatedAt: NOW - INTAKE_RESOLVED_CANDIDATE_RETENTION_MS
    })
    expect(normalizeIntakeState({ candidates: [expired] }, NOW).candidates).toEqual([])
  })
})
