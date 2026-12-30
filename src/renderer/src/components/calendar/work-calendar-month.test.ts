import { describe, expect, it } from 'vitest'
import { buildMonthWeeks, lastDayOfMonth, shiftMonth, weekendKind } from './work-calendar-month'

describe('buildMonthWeeks', () => {
  it('yields 4 weeks for Feb 2026 (starts Sunday) and 6 for Aug 2026', () => {
    const feb = buildMonthWeeks({ year: 2026, month: 2 })
    expect(feb).toHaveLength(4)
    expect(feb[0].days[0]).toBe('2026-02-01')
    expect(feb[3].days[6]).toBe('2026-02-28')
    const aug = buildMonthWeeks({ year: 2026, month: 8 })
    expect(aug).toHaveLength(6)
    expect(aug[0].days[0]).toBe('2026-07-26')
  })
  it('shifts across year boundaries', () => {
    expect(shiftMonth({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 })
    expect(shiftMonth({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 })
    expect(lastDayOfMonth({ year: 2028, month: 2 })).toBe('2028-02-29')
  })
})

describe('weekendKind', () => {
  it('reads the weekday from the date string alone', () => {
    expect(weekendKind('2026-09-06')).toBe('sunday')
    expect(weekendKind('2026-09-05')).toBe('saturday')
    expect(weekendKind('2026-09-03')).toBeNull()
  })
})
