import type { ProjectGroup } from '../../../../shared/types'
import { getWorkCalendarSpan } from '../../../../shared/work-schedule'
import { isWorkGroup } from '../../../../shared/project-groups'
import type { CalendarWeek } from './work-calendar-month'

/** One bar segment inside a single week row. */
export type WorkCalendarSegment = {
  group: ProjectGroup
  /** 0-based column of the first covered day in this week. */
  startColumn: number
  /** Number of covered days in this week (1..7). */
  span: number
  /** First segment of the Work's span (its real start date). */
  isSpanStart: boolean
  /**
   * Carries the Work's name. True for the real start and for the first piece
   * visible in this grid — a bar that began last month must still be readable this month.
   */
  showLabel: boolean
  /** Last segment of the Work's span. */
  isSpanEnd: boolean
  /** Only a start date was set: drawn as a kickoff marker. */
  startOnly: boolean
  /** The whole span is before `today`; drawn dimmed. */
  isPast: boolean
}

export type WorkCalendarWeekRow = {
  week: CalendarWeek
  /** Segments stacked into lanes so overlapping Works never share a row. */
  lanes: WorkCalendarSegment[][]
}

export function selectScheduledWorks(groups: readonly ProjectGroup[]): ProjectGroup[] {
  return groups.filter((group) => isWorkGroup(group) && getWorkCalendarSpan(group) !== null)
}

/**
 * Splits each scheduled Work's span across the given week rows. Works are
 * assigned to lanes greedily in start order so a long bar keeps one lane across
 * weeks when nothing collides with it.
 */
export function buildWorkCalendarRows(args: {
  groups: readonly ProjectGroup[]
  weeks: readonly CalendarWeek[]
  today: string
}): WorkCalendarWeekRow[] {
  const works = selectScheduledWorks(args.groups)
    .map((group) => ({ group, span: getWorkCalendarSpan(group)! }))
    .sort(
      (a, b) =>
        a.span.start.localeCompare(b.span.start) ||
        b.span.end.localeCompare(a.span.end) ||
        a.group.name.localeCompare(b.group.name)
    )

  const gridStart = args.weeks[0]?.days[0]
  return args.weeks.map((week) => {
    const weekStart = week.days[0]
    const weekEnd = week.days[6]
    const lanes: WorkCalendarSegment[][] = []
    for (const { group, span } of works) {
      if (span.end < weekStart || span.start > weekEnd) {
        continue
      }
      const from = span.start < weekStart ? weekStart : span.start
      const to = span.end > weekEnd ? weekEnd : span.end
      const startColumn = week.days.indexOf(from)
      const segment: WorkCalendarSegment = {
        group,
        startColumn,
        span: week.days.indexOf(to) - startColumn + 1,
        isSpanStart: from === span.start,
        showLabel: from === span.start || weekStart === gridStart,
        isSpanEnd: to === span.end,
        startOnly: span.startOnly,
        isPast: span.end < args.today
      }
      const lane = lanes.find((entries) =>
        entries.every(
          (other) =>
            other.startColumn + other.span <= segment.startColumn ||
            segment.startColumn + segment.span <= other.startColumn
        )
      )
      if (lane) {
        lane.push(segment)
      } else {
        lanes.push([segment])
      }
    }
    return { week, lanes }
  })
}

/** Works whose span touches `isoDate`, for the "+N more" popover. */
export function selectWorksOnDate(
  groups: readonly ProjectGroup[],
  isoDate: string
): ProjectGroup[] {
  return selectScheduledWorks(groups).filter((group) => {
    const span = getWorkCalendarSpan(group)!
    return span.start <= isoDate && isoDate <= span.end
  })
}

/** Row rhythm shared with the grid: bar/chip height 1.25rem + 0.125rem gap. */
const LANE_REM = 1.375
/** A lane whose every segment is a continuation line: 0.375rem line + 0.125rem gap. */
const THIN_LANE_REM = 0.5
const HEADER_REM = 1.75
/** Chips always get room for this many lines; anything more scrolls inside the cell. */
const MIN_CHIP_LINES = 3
const CHIP_PADDING_REM = 0.5

/**
 * Minimum height of a week row, decided by its Work bars only — chips never grow the
 * row. A busy month gets taller rows and the whole grid scrolls; a quiet one fills the screen.
 */
export function weekRowMinRem(
  lanes: readonly Pick<WorkCalendarSegment, 'showLabel'>[][],
  maxVisibleLanes: number
): number {
  // Why: a lane with no labelled segment is drawn as thin lines, so it costs far less height (10 §10-9).
  const barsRem = lanes
    .slice(0, maxVisibleLanes)
    .reduce(
      (total, lane) =>
        total + (lane.some((segment) => segment.showLabel) ? LANE_REM : THIN_LANE_REM),
      0
    )
  const moreRow = lanes.length > maxVisibleLanes ? LANE_REM : 0
  return HEADER_REM + barsRem + moreRow + MIN_CHIP_LINES * LANE_REM + CHIP_PADDING_REM
}
