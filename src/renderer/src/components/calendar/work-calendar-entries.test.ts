import { describe, expect, it } from 'vitest'
import type { ProjectGroup } from '../../../../shared/types'
import { buildWorkCalendarRows, selectWorksOnDate, weekRowMinRem } from './work-calendar-entries'
import { buildMonthWeeks } from './work-calendar-month'

function work(id: string, dates: Pick<ProjectGroup, 'startDate' | 'dueDate'>): ProjectGroup {
  return {
    id,
    name: id,
    parentPath: null,
    parentGroupId: null,
    createdFrom: 'manual',
    tabOrder: 0,
    isCollapsed: false,
    color: null,
    createdAt: 0,
    updatedAt: 0,
    ...dates
  }
}

const SEPT = buildMonthWeeks({ year: 2026, month: 9 }) // 2026-08-30 .. 2026-10-03
const TODAY = '2026-09-15'

function segmentsOf(rows: ReturnType<typeof buildWorkCalendarRows>, id: string) {
  return rows.flatMap((row, weekIndex) =>
    row.lanes.flatMap((lane, laneIndex) =>
      lane
        .filter((segment) => segment.group.id === id)
        .map((segment) => ({ weekIndex, laneIndex, ...segment, group: undefined }))
    )
  )
}

describe('buildWorkCalendarRows', () => {
  it('splits a span at week boundaries and labels only the first piece', () => {
    const rows = buildWorkCalendarRows({
      groups: [work('a', { startDate: '2026-09-03', dueDate: '2026-09-09' })],
      weeks: SEPT,
      today: TODAY
    })
    const segments = segmentsOf(rows, 'a')
    expect(segments).toHaveLength(2)
    expect(segments[0]).toMatchObject({
      weekIndex: 0,
      startColumn: 4,
      span: 3,
      isSpanStart: true,
      showLabel: true,
      isSpanEnd: false
    })
    expect(segments[1]).toMatchObject({
      weekIndex: 1,
      startColumn: 0,
      span: 4,
      isSpanStart: false,
      showLabel: false,
      isSpanEnd: true
    })
  })
  it('due-only, start-only and inverted spans take one cell', () => {
    const rows = buildWorkCalendarRows({
      groups: [
        work('due', { dueDate: '2026-09-10' }),
        work('start', { startDate: '2026-09-10' }),
        work('inv', { startDate: '2026-09-20', dueDate: '2026-09-10' })
      ],
      weeks: SEPT,
      today: TODAY
    })
    for (const id of ['due', 'start', 'inv']) {
      const [segment] = segmentsOf(rows, id)
      expect(segment).toMatchObject({ weekIndex: 1, startColumn: 4, span: 1 })
    }
    expect(segmentsOf(rows, 'start')[0].startOnly).toBe(true)
    expect(segmentsOf(rows, 'due')[0].startOnly).toBe(false)
  })
  it('labels the first visible piece of a bar that began before the grid', () => {
    const rows = buildWorkCalendarRows({
      groups: [work('long', { startDate: '2026-08-10', dueDate: '2026-09-20' })],
      weeks: SEPT,
      today: TODAY
    })
    const segments = segmentsOf(rows, 'long')
    expect(segments[0]).toMatchObject({ weekIndex: 0, isSpanStart: false, showLabel: true })
    expect(segments.slice(1).every((segment) => !segment.showLabel)).toBe(true)
  })

  it('excludes works outside the month and shows a month-crossing bar in both months', () => {
    const groups = [
      work('gone', { startDate: '2026-11-01', dueDate: '2026-11-03' }),
      work('cross', { startDate: '2026-09-28', dueDate: '2026-10-06' }),
      work('undated', {})
    ]
    const sept = buildWorkCalendarRows({ groups, weeks: SEPT, today: TODAY })
    expect(segmentsOf(sept, 'gone')).toHaveLength(0)
    expect(segmentsOf(sept, 'undated')).toHaveLength(0)
    expect(segmentsOf(sept, 'cross')).toHaveLength(1)
    const oct = buildWorkCalendarRows({
      groups,
      weeks: buildMonthWeeks({ year: 2026, month: 10 }),
      today: TODAY
    })
    expect(segmentsOf(oct, 'cross').length).toBeGreaterThan(0)
  })
  it('stacks overlapping works into separate lanes and dims fully past ones', () => {
    const rows = buildWorkCalendarRows({
      groups: [
        work('a', { startDate: '2026-09-01', dueDate: '2026-09-03' }),
        work('b', { startDate: '2026-09-02', dueDate: '2026-09-04' })
      ],
      weeks: SEPT,
      today: TODAY
    })
    expect(segmentsOf(rows, 'a')[0].laneIndex).toBe(0)
    expect(segmentsOf(rows, 'b')[0].laneIndex).toBe(1)
    expect(segmentsOf(rows, 'a')[0].isPast).toBe(true)
  })
  it('selectWorksOnDate lists works touching a day', () => {
    const groups = [work('a', { startDate: '2026-09-01', dueDate: '2026-09-03' })]
    expect(selectWorksOnDate(groups, '2026-09-02').map((g) => g.id)).toEqual(['a'])
    expect(selectWorksOnDate(groups, '2026-09-04')).toEqual([])
  })
})

describe('weekRowMinRem', () => {
  const thick = [{ showLabel: true }]
  const thin = [{ showLabel: false }]

  it('grows with visible bar lanes plus the +N row, never past the visible cap', () => {
    const none = weekRowMinRem([], 4)
    expect(weekRowMinRem([thick, thick], 4) - none).toBeCloseTo(2 * 1.375)
    expect(weekRowMinRem([thick, thick, thick, thick], 4) - none).toBeCloseTo(4 * 1.375)
    expect(weekRowMinRem(Array(9).fill(thick), 4) - none).toBeCloseTo(5 * 1.375)
  })

  it('charges continuation-only lanes the thin line height', () => {
    const none = weekRowMinRem([], 4)
    expect(weekRowMinRem([thin, thin], 4) - none).toBeCloseTo(2 * 0.5)
    expect(weekRowMinRem([[{ showLabel: false }, { showLabel: true }]], 4) - none).toBeCloseTo(
      1.375
    )
  })
})
