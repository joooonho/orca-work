import type { ProjectGroup } from './types'

/** Due dates within this many days count as "soon" and are emphasized in lists. */
export const DUE_SOON_DAYS = 7

export type WorkDueState =
  | { kind: 'none' }
  | { kind: 'overdue'; days: number }
  | { kind: 'today' }
  | { kind: 'upcoming'; days: number }

const DAY_MS = 86_400_000

/** Local calendar date as `YYYY-MM-DD`; the schedule has no time or timezone component. */
export function todayIsoDate(now = new Date()): string {
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** Why: `Date.UTC` keeps day arithmetic exact across local DST transitions (23h/25h days). */
export function isoDateToUtcMs(isoDate: string): number {
  const [year, month, day] = isoDate.split('-').map(Number)
  return Date.UTC(year, month - 1, day)
}

export function utcMsToIsoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  return utcMsToIsoDate(isoDateToUtcMs(isoDate) + days * DAY_MS)
}

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export function diffIsoDateDays(from: string, to: string): number {
  return Math.round((isoDateToUtcMs(to) - isoDateToUtcMs(from)) / DAY_MS)
}

export function getWorkDueState(dueDate: string | undefined, today: string): WorkDueState {
  if (!dueDate) {
    return { kind: 'none' }
  }
  const days = diffIsoDateDays(today, dueDate)
  if (days === 0) {
    return { kind: 'today' }
  }
  return days < 0 ? { kind: 'overdue', days: -days } : { kind: 'upcoming', days }
}

export function formatDueLabel(state: WorkDueState): string {
  switch (state.kind) {
    case 'none':
      return ''
    case 'today':
      return 'D-day'
    case 'overdue':
      return `D+${state.days}`
    case 'upcoming':
      return `D-${state.days}`
  }
}

export function isDueSoon(state: WorkDueState): boolean {
  return state.kind === 'today' || (state.kind === 'upcoming' && state.days <= DUE_SOON_DAYS)
}

export type WorkCalendarSpan = {
  start: string
  end: string
  /** Only a start date was given; the calendar marks that day as a kickoff. */
  startOnly: boolean
}

/**
 * The inclusive date range a Work occupies on the calendar. A due date alone or
 * an inverted range (start after due) collapses onto the due day; a start date
 * alone marks that day only.
 */
export function getWorkCalendarSpan(
  group: Pick<ProjectGroup, 'startDate' | 'dueDate'>
): WorkCalendarSpan | null {
  const { startDate, dueDate } = group
  if (dueDate) {
    const start = startDate && startDate <= dueDate ? startDate : dueDate
    return { start, end: dueDate, startOnly: false }
  }
  if (startDate) {
    return { start: startDate, end: startDate, startOnly: true }
  }
  return null
}
