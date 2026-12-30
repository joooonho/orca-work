import { describe, expect, it } from 'vitest'
import type { IntakeCandidate } from '../../../../shared/intake-types'
import {
  buildAcceptRequest,
  canAcceptCandidate,
  draftProblem,
  duePhraseSpan,
  initialDraft
} from './intake-candidate-draft'

function candidate(overrides: Partial<IntakeCandidate> = {}): IntakeCandidate {
  return {
    id: 'messenger:direct-1:10-12',
    roundId: 'round-1',
    kind: 'work',
    title: '인증서 교체',
    due: { date: '2026-10-07', phrase: '다음 주 수요일까지' },
    origin: {
      connectorId: 'portal-connector',
      source: 'messenger',
      roomRef: 'direct-1',
      roomLabel: '홍길동',
      roomKind: 'direct',
      sender: '홍길동',
      refs: ['10', '12'],
      excerpt: '인증서가 만료됩니다.\n다음 주 수요일까지 교체 부탁드려요'
    },
    confidence: 'high',
    reviewReasons: [],
    state: 'pending',
    createdAt: 1,
    updatedAt: 1,
    ...overrides
  }
}

describe('initialDraft', () => {
  it('starts an item as an item with its date and time', () => {
    const draft = initialDraft(
      candidate({ kind: 'item', due: { date: '2026-10-02', time: '09:00', phrase: '10/2' } })
    )
    expect(draft).toMatchObject({ as: 'item', date: '2026-10-02', time: '09:00', workId: null })
  })

  it('defaults the attach target to the Work a duplicate points at', () => {
    const draft = initialDraft(
      candidate({
        reviewReasons: ['duplicate'],
        duplicateOf: { kind: 'work', id: 'work-9', title: '인증서', basis: 'evidence' }
      })
    )
    expect(draft).toMatchObject({ as: 'work', workId: 'work-9' })
  })

  it('leaves the attach target empty when the duplicate is a schedule item', () => {
    const draft = initialDraft(
      candidate({
        duplicateOf: { kind: 'schedule-item', id: 'item-1', title: 'x', basis: 'title' }
      })
    )
    expect(draft.workId).toBeNull()
  })
})

describe('draftProblem', () => {
  const base = initialDraft(candidate())

  it('blocks a new Work while no base folder is set', () => {
    expect(draftProblem(base, true)).toBe('folder-rule-missing')
    expect(draftProblem(base, false)).toBeNull()
  })

  it('asks for a date only for an item, and a target only for an attach', () => {
    expect(draftProblem({ ...base, as: 'item', date: '' }, false)).toBe('date-missing')
    expect(draftProblem({ ...base, as: 'work', date: '' }, false)).toBeNull()
    expect(draftProblem({ ...base, as: 'attach', workId: null }, true)).toBe('work-missing')
    expect(draftProblem({ ...base, as: 'attach', workId: 'w' }, true)).toBeNull()
  })

  it('needs a name for a Work or an item', () => {
    expect(draftProblem({ ...base, title: '  ' }, false)).toBe('title-missing')
  })
})

describe('buildAcceptRequest', () => {
  it('sends an emptied Work date as null so the connector date is dropped', () => {
    const request = buildAcceptRequest(candidate(), { ...initialDraft(candidate()), date: '' })
    expect(request).toEqual({
      candidateId: 'messenger:direct-1:10-12',
      as: 'work',
      title: '인증서 교체',
      date: null
    })
  })

  it('sends an item time only when one is set', () => {
    const item = candidate({ kind: 'item' })
    expect(buildAcceptRequest(item, { ...initialDraft(item), time: '' })).not.toHaveProperty('time')
    expect(buildAcceptRequest(item, { ...initialDraft(item), time: '14:30' })).toMatchObject({
      as: 'item',
      date: '2026-10-07',
      time: '14:30'
    })
  })

  it('sends the chosen Work for an attach', () => {
    const request = buildAcceptRequest(candidate(), {
      ...initialDraft(candidate()),
      as: 'attach',
      workId: 'work-3'
    })
    expect(request).toMatchObject({ as: 'attach', workId: 'work-3' })
    expect(request).not.toHaveProperty('date')
  })
})

describe('canAcceptCandidate', () => {
  it('follows main: pending, reverted, or excluded, never a row without a candidate', () => {
    expect(canAcceptCandidate(candidate({ state: 'reverted' }))).toBe(true)
    expect(canAcceptCandidate(candidate({ state: 'registered' }))).toBe(false)
    expect(canAcceptCandidate(candidate({ state: 'excluded', kind: 'none' }))).toBe(false)
    expect(canAcceptCandidate(candidate({ state: 'dismissed' }))).toBe(false)
  })
})

describe('duePhraseSpan', () => {
  it('marks the phrase the date came from when the excerpt quotes it', () => {
    const subject = candidate()
    const span = duePhraseSpan(subject)
    expect(span && subject.origin.excerpt.slice(span.start, span.end)).toBe('다음 주 수요일까지')
  })

  it('marks nothing when the phrase is not in the excerpt or there is no date', () => {
    expect(duePhraseSpan(candidate({ due: { date: '2026-10-07', phrase: '모레' } }))).toBeNull()
    expect(duePhraseSpan(candidate({ due: undefined }))).toBeNull()
  })
})
