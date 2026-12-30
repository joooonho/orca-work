import { describe, expect, it } from 'vitest'
import { getWorkStatus, isWorkStatus, normalizeWorkStatus, WORK_STATUSES } from './work-status'
import { normalizeProjectGroups } from './project-groups'

describe('getWorkStatus', () => {
  it('falls back to in-progress for a Work saved before the field existed', () => {
    expect(getWorkStatus({})).toBe('in-progress')
  })

  it('falls back to in-progress for a value it does not know', () => {
    expect(getWorkStatus({ status: 'archived' })).toBe('in-progress')
  })

  it('returns every known status unchanged', () => {
    for (const definition of WORK_STATUSES) {
      expect(getWorkStatus({ status: definition.id })).toBe(definition.id)
    }
  })
})

describe('isWorkStatus', () => {
  it('rejects non-strings and unknown ids', () => {
    expect(isWorkStatus(undefined)).toBe(false)
    expect(isWorkStatus(3)).toBe(false)
    expect(isWorkStatus('done')).toBe(false)
    expect(isWorkStatus('completed')).toBe(true)
  })
})

describe('normalizeWorkStatus', () => {
  it('drops anything it cannot recognize so the reader falls back', () => {
    expect(normalizeWorkStatus('')).toBeUndefined()
    expect(normalizeWorkStatus('nope')).toBeUndefined()
    expect(normalizeWorkStatus('on-hold')).toBe('on-hold')
  })
})

describe('normalizeProjectGroups', () => {
  const base = {
    id: 'w1',
    name: 'acme',
    parentPath: null,
    parentGroupId: null,
    createdFrom: 'manual' as const,
    tabOrder: 0,
    isCollapsed: false,
    color: null,
    createdAt: 1,
    updatedAt: 1
  }

  // Why: this is the restart path — a status that survives the UI but not this
  // function looks saved until the app reloads.
  it('keeps a stored status across a reload', () => {
    const [group] = normalizeProjectGroups([{ ...base, status: 'on-hold' }])
    expect(group?.status).toBe('on-hold')
  })

  it('drops an unknown status rather than persisting it', () => {
    const [group] = normalizeProjectGroups([{ ...base, status: 'archived' }])
    expect(group?.status).toBeUndefined()
    expect(getWorkStatus(group ?? {})).toBe('in-progress')
  })

  it('leaves the field absent when nothing was stored', () => {
    const [group] = normalizeProjectGroups([base])
    expect('status' in (group ?? {})).toBe(false)
  })
})
