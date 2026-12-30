import { describe, expect, it } from 'vitest'
import { normalizeIntakeOrigin, normalizeIntakeProvenance } from './intake-provenance'
import type { IntakeOrigin, IntakeProvenance, IntakeProvenanceOrigin } from './intake-types'
import { normalizeProjectGroups } from './project-groups'
import { normalizeScheduleItems } from './schedule-items'

const ORIGIN: IntakeOrigin = {
  connectorId: 'portal-connector',
  source: 'messenger',
  roomRef: 'direct-2291',
  roomLabel: '김민수',
  roomKind: 'direct',
  sender: '김민수',
  at: '2026-09-28T11:40:12+09:00',
  refs: ['88213', '88214'],
  excerpt: '샘플 결제 포털 인증서가 10/2에 만료됩니다.'
}

const PROVENANCE_ORIGIN: IntakeProvenanceOrigin = {
  ...ORIGIN,
  candidateId: 'messenger:direct-2291:88213-88214',
  roundId: 'round-1',
  attachedAt: 1_790_000_000_000
}

const PROVENANCE: IntakeProvenance = {
  kind: 'created-by-intake',
  connectorId: 'portal-connector',
  roundId: 'round-1',
  candidateId: 'messenger:direct-2291:88213-88214',
  createdAt: 1_790_000_000_000,
  origins: [PROVENANCE_ORIGIN],
  writtenFiles: ['/vault/교체/원문.md']
}

describe('normalizeIntakeOrigin', () => {
  it('keeps a well-formed origin as is', () => {
    expect(normalizeIntakeOrigin(ORIGIN)).toEqual(ORIGIN)
  })

  it('caps the excerpt at 500 characters without splitting a character', () => {
    const origin = normalizeIntakeOrigin({ ...ORIGIN, excerpt: '가'.repeat(600) })
    expect(origin?.excerpt).toBe('가'.repeat(500))
  })

  it('rejects an origin without a connector, room, or known room kind', () => {
    expect(normalizeIntakeOrigin({ ...ORIGIN, connectorId: '' })).toBeUndefined()
    expect(normalizeIntakeOrigin({ ...ORIGIN, roomRef: 7 })).toBeUndefined()
    expect(normalizeIntakeOrigin({ ...ORIGIN, roomKind: 'channel' })).toBeUndefined()
  })

  it('keeps an origin the server gave no time for', () => {
    const { at: _at, ...untimed } = ORIGIN
    expect(normalizeIntakeOrigin(untimed)).toEqual(untimed)
  })
})

describe('normalizeIntakeProvenance', () => {
  it('keeps a well-formed provenance and drops unknown keys', () => {
    expect(normalizeIntakeProvenance({ ...PROVENANCE, seenAt: 5, extra: true })).toEqual({
      ...PROVENANCE,
      seenAt: 5
    })
  })

  it('drops malformed origins and file entries but keeps the record', () => {
    expect(
      normalizeIntakeProvenance({
        ...PROVENANCE,
        origins: [PROVENANCE_ORIGIN, ORIGIN, { connectorId: 'portal-connector' }],
        writtenFiles: ['/vault/교체/원문.md', '', 3]
      })
    ).toEqual(PROVENANCE)
  })

  it('keeps the folders an accept created and drops malformed entries', () => {
    expect(
      normalizeIntakeProvenance({
        ...PROVENANCE,
        createdFolders: ['/vault/26년 9월 이슈', '', 7, '/vault/26년 9월 이슈/9월 24일 ~ 9월 30일']
      })
    ).toEqual({
      ...PROVENANCE,
      createdFolders: ['/vault/26년 9월 이슈', '/vault/26년 9월 이슈/9월 24일 ~ 9월 30일']
    })
    expect(normalizeIntakeProvenance({ ...PROVENANCE, createdFolders: [] })).toEqual(PROVENANCE)
  })

  it('keeps the base folder recorded at accept and drops an empty one', () => {
    expect(
      normalizeIntakeProvenance({ ...PROVENANCE, baseFolder: '/vault/Acme 3.0 이슈' })
    ).toEqual({
      ...PROVENANCE,
      baseFolder: '/vault/Acme 3.0 이슈'
    })
    expect(normalizeIntakeProvenance({ ...PROVENANCE, baseFolder: '' })).toEqual(PROVENANCE)
    expect(normalizeIntakeProvenance({ ...PROVENANCE, baseFolder: 7 })).toEqual(PROVENANCE)
  })

  it('keeps the PM guide digest, and reads a record without one as before', () => {
    const digest = 'a'.repeat(64)
    expect(normalizeIntakeProvenance({ ...PROVENANCE, pmGuideSha256: digest })).toEqual({
      ...PROVENANCE,
      pmGuideSha256: digest
    })
    expect(normalizeIntakeProvenance({ ...PROVENANCE, pmGuideSha256: 'not-a-digest' })).toEqual(
      PROVENANCE
    )
    expect(normalizeIntakeProvenance(PROVENANCE)).not.toHaveProperty('pmGuideSha256')
  })

  it('keeps an attached-by-intake record and the due date an attach filled', () => {
    const attached = {
      ...PROVENANCE,
      kind: 'attached-by-intake',
      origins: [{ ...PROVENANCE_ORIGIN, filledDueDate: '2026-10-07' }]
    }
    expect(normalizeIntakeProvenance(attached)).toEqual(attached)
  })

  it('reads a record of another kind or without ids as absent', () => {
    expect(normalizeIntakeProvenance({ ...PROVENANCE, kind: 'created-by-automation' })).toBe(
      undefined
    )
    expect(normalizeIntakeProvenance({ ...PROVENANCE, candidateId: '' })).toBeUndefined()
    expect(normalizeIntakeProvenance({ ...PROVENANCE, createdAt: Number.NaN })).toBeUndefined()
    expect(normalizeIntakeProvenance('created-by-intake')).toBeUndefined()
  })
})

describe('load-time normalizers keep intake fields', () => {
  it('keeps createdFrom intake and the provenance of a persisted Work', () => {
    const [group] = normalizeProjectGroups([
      {
        id: 'work-1',
        name: '샘플 결제 포털 SSL 인증서 교체',
        parentPath: null,
        parentGroupId: null,
        createdFrom: 'intake',
        status: 'pending',
        intakeProvenance: PROVENANCE,
        tabOrder: 0,
        isCollapsed: false,
        color: null,
        createdAt: 1,
        updatedAt: 1
      }
    ])
    expect(group).toMatchObject({
      createdFrom: 'intake',
      status: 'pending',
      intakeProvenance: PROVENANCE
    })
  })

  it('still falls back to manual for an unknown createdFrom', () => {
    const [group] = normalizeProjectGroups([{ id: 'work-1', name: 'x', createdFrom: 'robot' }])
    expect(group.createdFrom).toBe('manual')
    expect(group).not.toHaveProperty('intakeProvenance')
  })

  it('keeps the provenance of a persisted schedule item', () => {
    const [item] = normalizeScheduleItems(
      [
        {
          id: 'item-1',
          title: '인증서 만료',
          date: '2026-10-02',
          projectGroupId: null,
          done: false,
          intakeProvenance: PROVENANCE,
          createdAt: 1,
          updatedAt: 1
        }
      ],
      []
    )
    expect(item.intakeProvenance).toEqual(PROVENANCE)
  })
})
