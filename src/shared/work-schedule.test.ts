import { describe, expect, it } from 'vitest'
import {
  diffIsoDateDays,
  formatDueLabel,
  getWorkCalendarSpan,
  getWorkDueState,
  isDueSoon,
  todayIsoDate
} from './work-schedule'
import { normalizeWorkDate } from './project-groups'

describe('getWorkDueState', () => {
  it('is none without a due date', () => {
    expect(getWorkDueState(undefined, '2026-09-10')).toEqual({ kind: 'none' })
  })
  it('is today on the due date, upcoming/overdue by whole days', () => {
    expect(getWorkDueState('2026-09-10', '2026-09-10')).toEqual({ kind: 'today' })
    expect(getWorkDueState('2026-09-11', '2026-09-10')).toEqual({ kind: 'upcoming', days: 1 })
    expect(getWorkDueState('2026-09-09', '2026-09-10')).toEqual({ kind: 'overdue', days: 1 })
  })
  it('counts exact days across DST transition weeks', () => {
    // US spring-forward (2026-03-08) and fall-back (2026-11-01) weeks.
    expect(diffIsoDateDays('2026-03-07', '2026-03-14')).toBe(7)
    expect(diffIsoDateDays('2026-10-31', '2026-11-07')).toBe(7)
  })
  it('formats labels and soon-ness', () => {
    expect(formatDueLabel({ kind: 'none' })).toBe('')
    expect(formatDueLabel({ kind: 'today' })).toBe('D-day')
    expect(formatDueLabel({ kind: 'upcoming', days: 7 })).toBe('D-7')
    expect(formatDueLabel({ kind: 'overdue', days: 3 })).toBe('D+3')
    expect(isDueSoon({ kind: 'upcoming', days: 7 })).toBe(true)
    expect(isDueSoon({ kind: 'upcoming', days: 8 })).toBe(false)
    expect(isDueSoon({ kind: 'overdue', days: 1 })).toBe(false)
  })
  it('todayIsoDate uses the local calendar date', () => {
    expect(todayIsoDate(new Date(2026, 8, 5, 23, 59))).toBe('2026-09-05')
  })
})

describe('normalizeWorkDate', () => {
  it('accepts only YYYY-MM-DD', () => {
    expect(normalizeWorkDate('2026-09-30')).toBe('2026-09-30')
    for (const bad of ['', '2026/09/30', '2026-9-3', 20260930, null, undefined]) {
      expect(normalizeWorkDate(bad)).toBeUndefined()
    }
  })
})

describe('getWorkCalendarSpan', () => {
  it('spans start to due, collapses due-only and inverted onto the due day, marks start-only', () => {
    expect(getWorkCalendarSpan({ startDate: '2026-09-01', dueDate: '2026-09-10' })).toEqual({
      start: '2026-09-01',
      end: '2026-09-10',
      startOnly: false
    })
    expect(getWorkCalendarSpan({ dueDate: '2026-09-10' })).toEqual({
      start: '2026-09-10',
      end: '2026-09-10',
      startOnly: false
    })
    expect(getWorkCalendarSpan({ startDate: '2026-09-20', dueDate: '2026-09-10' })).toEqual({
      start: '2026-09-10',
      end: '2026-09-10',
      startOnly: false
    })
    expect(getWorkCalendarSpan({ startDate: '2026-09-01' })).toEqual({
      start: '2026-09-01',
      end: '2026-09-01',
      startOnly: true
    })
    expect(getWorkCalendarSpan({})).toBeNull()
  })
})
