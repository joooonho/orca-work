import { describe, expect, it } from 'vitest'
import type { ScheduleItem } from './types'
import {
  getScheduleItemState,
  reorderScheduleItemsInDay,
  resolveScheduleItemColor,
  normalizeScheduleItems,
  normalizeScheduleTime,
  selectScheduleItemsInRange,
  sortScheduleItems
} from './schedule-items'

function item(overrides: Partial<ScheduleItem>): ScheduleItem {
  return {
    id: overrides.id ?? 'item',
    title: 'x',
    date: '2026-09-03',
    projectGroupId: null,
    done: false,
    createdAt: 1,
    updatedAt: 1,
    ...overrides
  }
}

describe('normalizeScheduleTime', () => {
  it('accepts HH:mm only', () => {
    expect(normalizeScheduleTime('09:00')).toBe('09:00')
    expect(normalizeScheduleTime('23:59')).toBe('23:59')
    expect(normalizeScheduleTime('9:00')).toBeUndefined()
    expect(normalizeScheduleTime('24:00')).toBeUndefined()
    expect(normalizeScheduleTime('')).toBeUndefined()
    expect(normalizeScheduleTime(900)).toBeUndefined()
  })
})

describe('normalizeScheduleItems', () => {
  const groups = [{ id: 'work-1' }]

  it('drops items without a title or a valid date', () => {
    expect(
      normalizeScheduleItems(
        [
          { id: 'a', title: '  ', date: '2026-09-03' },
          { id: 'b', title: 'ok', date: '2026/09/03' },
          { id: 'c', title: 'ok', date: '2026-09-03' }
        ],
        groups
      ).map((entry) => entry.id)
    ).toEqual(['c'])
  })

  it('detaches items whose Work is gone but keeps them', () => {
    const [kept] = normalizeScheduleItems(
      [{ id: 'a', title: 'reply', date: '2026-09-03', projectGroupId: 'missing' }],
      groups
    )
    expect(kept.projectGroupId).toBeNull()
    expect(
      normalizeScheduleItems(
        [{ id: 'a', title: 'reply', date: '2026-09-03', projectGroupId: 'work-1' }],
        groups
      )[0].projectGroupId
    ).toBe('work-1')
  })

  it('strips invalid time and coerces done to a real boolean', () => {
    const [entry] = normalizeScheduleItems(
      [{ id: 'a', title: 'x', date: '2026-09-03', time: '9:00', done: 'true' }],
      groups
    )
    expect(entry.time).toBeUndefined()
    expect(entry.done).toBe(false)
    expect(Object.keys(entry)).not.toContain('time')
  })
})

describe('getScheduleItemState', () => {
  it('prefers done, then overdue, today, upcoming', () => {
    expect(getScheduleItemState(item({ date: '2026-09-01', done: true }), '2026-09-03')).toBe(
      'done'
    )
    expect(getScheduleItemState(item({ date: '2026-09-02' }), '2026-09-03')).toBe('overdue')
    expect(getScheduleItemState(item({ date: '2026-09-03' }), '2026-09-03')).toBe('today')
    expect(getScheduleItemState(item({ date: '2026-09-04' }), '2026-09-03')).toBe('upcoming')
  })
})

describe('sortScheduleItems', () => {
  it('orders by date, then timed items by time before all-day items by title', () => {
    const sorted = sortScheduleItems([
      item({ id: 'allday-b', title: 'b' }),
      item({ id: 'late', time: '15:00' }),
      item({ id: 'tomorrow', date: '2026-09-04', time: '08:00' }),
      item({ id: 'allday-a', title: 'a' }),
      item({ id: 'early', time: '09:00' })
    ])
    expect(sorted.map((entry) => entry.id)).toEqual([
      'early',
      'late',
      'allday-a',
      'allday-b',
      'tomorrow'
    ])
  })
})

describe('resolveScheduleItemColor', () => {
  it('prefers the item color, then the Work color, then the neutral grey', () => {
    expect(resolveScheduleItemColor({ color: '#ef4444' }, { color: '#22c55e' })).toBe('#ef4444')
    expect(resolveScheduleItemColor({}, { color: '#22c55e' })).toBe('#22c55e')
    expect(resolveScheduleItemColor({}, undefined)).toBe('#737373')
  })

  it('normalizes the color and drops malformed ones', () => {
    const items = normalizeScheduleItems(
      [item({ id: 'ok', color: 'EF4444' }), item({ id: 'bad', color: 'red' })],
      []
    )
    expect(items.find((entry) => entry.id === 'ok')?.color).toBe('#ef4444')
    expect('color' in items.find((entry) => entry.id === 'bad')!).toBe(false)
  })
})

describe('sortScheduleItems with sortOrder', () => {
  it('puts manually ordered items first — timed ones included — then the default order', () => {
    const sorted = sortScheduleItems([
      item({ id: 'timed-unordered', time: '08:00' }),
      item({ id: 'allday-unordered', title: 'z' }),
      item({ id: 'second', time: '15:00', sortOrder: 1 }),
      item({ id: 'first', title: 'zz', sortOrder: 0 })
    ])
    expect(sorted.map((entry) => entry.id)).toEqual([
      'first',
      'second',
      'timed-unordered',
      'allday-unordered'
    ])
  })
})

describe('reorderScheduleItemsInDay', () => {
  const items = [
    item({ id: 'a', time: '09:00' }),
    item({ id: 'b', time: '10:00' }),
    item({ id: 'c', title: 'c' }),
    item({ id: 'other-day', date: '2026-09-04' })
  ]

  it('numbers the day in the dropped order and ignores ids from other days', () => {
    expect(reorderScheduleItemsInDay(items, '2026-09-03', ['c', 'a', 'b', 'other-day'])).toEqual([
      { id: 'c', sortOrder: 0 },
      { id: 'a', sortOrder: 1 },
      { id: 'b', sortOrder: 2 }
    ])
  })

  it('keeps items missing from the list at the end and writes only what changed', () => {
    const numbered = [
      item({ id: 'a', sortOrder: 0 }),
      item({ id: 'b', sortOrder: 1 }),
      item({ id: 'c', sortOrder: 2 })
    ]
    expect(reorderScheduleItemsInDay(numbered, '2026-09-03', ['b', 'a'])).toEqual([
      { id: 'b', sortOrder: 0 },
      { id: 'a', sortOrder: 1 }
    ])
    expect(reorderScheduleItemsInDay(numbered, '2026-09-03', ['a', 'b', 'c'])).toEqual([])
  })
})

describe('selectScheduleItemsInRange', () => {
  it('is inclusive on both ends and each bound is optional', () => {
    const items = [
      item({ id: 'a', date: '2026-09-01' }),
      item({ id: 'b', date: '2026-09-05' }),
      item({ id: 'c', date: '2026-09-09' })
    ]
    expect(
      selectScheduleItemsInRange(items, { from: '2026-09-05', to: '2026-09-09' }).map((e) => e.id)
    ).toEqual(['b', 'c'])
    expect(selectScheduleItemsInRange(items, { to: '2026-09-01' }).map((e) => e.id)).toEqual(['a'])
  })
})
