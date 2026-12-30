import { describe, expect, it } from 'vitest'
import type { IntakeCandidate } from './intake-types'
import { buildIntakeWorkCreateInput } from './intake-work-input'
import { createProjectGroup, isWorkGroup } from './project-groups'
import { getWorkStatus } from './work-status'

const CANDIDATE: Pick<IntakeCandidate, 'id' | 'roundId' | 'title' | 'origin'> = {
  id: 'messenger:direct-1802:77120-77121',
  roundId: 'round-7',
  title: '  ehr 연동 개발 서버 접속 확인 ',
  origin: {
    connectorId: 'portal-connector',
    source: 'messenger',
    roomRef: 'direct-1802',
    roomLabel: '김민수',
    roomKind: 'direct',
    sender: '김민수',
    at: '2026-09-28T09:31:00+09:00',
    refs: ['77120', '77121'],
    excerpt: 'ehr 연동 개발 서버 계정 발급해 드렸습니다.'
  }
}

describe('buildIntakeWorkCreateInput', () => {
  it('always marks the Work as intake-created and pending', () => {
    const input = buildIntakeWorkCreateInput(CANDIDATE, {
      now: 42,
      writtenFiles: ['/vault/ehr/원문.md']
    })

    expect(input).toEqual({
      name: 'ehr 연동 개발 서버 접속 확인',
      createdFrom: 'intake',
      status: 'pending',
      intakeProvenance: {
        kind: 'created-by-intake',
        connectorId: 'portal-connector',
        roundId: 'round-7',
        candidateId: 'messenger:direct-1802:77120-77121',
        createdAt: 42,
        origins: [
          { ...CANDIDATE.origin, candidateId: CANDIDATE.id, roundId: 'round-7', attachedAt: 42 }
        ],
        writtenFiles: ['/vault/ehr/원문.md']
      }
    })
  })

  it('creates a Work that is listed but stays out of the in-progress sidebar', () => {
    const group = createProjectGroup({
      ...buildIntakeWorkCreateInput(CANDIDATE, { now: 42 }),
      tabOrder: 0,
      now: 42
    })

    expect(isWorkGroup(group)).toBe(true)
    expect(getWorkStatus(group)).toBe('pending')
    expect(group.intakeProvenance?.candidateId).toBe(CANDIDATE.id)
    expect(group.intakeProvenance?.writtenFiles).toEqual([])
  })
})
