import { addDaysToIsoDate, isoDateToUtcMs } from '../../../../shared/work-schedule'

/** Weeks start on Sunday for now; a user setting can replace this constant later. */
export const WEEK_STARTS_ON = 0

export type CalendarMonth = { year: number; month: number }

export type CalendarWeek = {
  /** Seven `YYYY-MM-DD` values, first is the week start. */
  days: string[]
}

export function monthOfIsoDate(isoDate: string): CalendarMonth {
  const [year, month] = isoDate.split('-').map(Number)
  return { year, month }
}

export function shiftMonth(month: CalendarMonth, delta: number): CalendarMonth {
  const index = month.year * 12 + (month.month - 1) + delta
  return { year: Math.floor(index / 12), month: (index % 12) + 1 }
}

export function firstDayOfMonth(month: CalendarMonth): string {
  return `${month.year}-${String(month.month).padStart(2, '0')}-01`
}

export function lastDayOfMonth(month: CalendarMonth): string {
  return addDaysToIsoDate(firstDayOfMonth(shiftMonth(month, 1)), -1)
}

export function isInMonth(isoDate: string, month: CalendarMonth): boolean {
  return isoDate.startsWith(firstDayOfMonth(month).slice(0, 7))
}

/** The rows of a month grid: whole weeks covering the month, 4 to 6 of them. */
export function buildMonthWeeks(month: CalendarMonth): CalendarWeek[] {
  const first = firstDayOfMonth(month)
  const last = lastDayOfMonth(month)
  const firstWeekday = new Date(isoDateToUtcMs(first)).getUTCDay()
  let cursor = addDaysToIsoDate(first, -((firstWeekday - WEEK_STARTS_ON + 7) % 7))
  const weeks: CalendarWeek[] = []
  while (cursor <= last) {
    const days: string[] = []
    for (let i = 0; i < 7; i += 1) {
      days.push(addDaysToIsoDate(cursor, i))
    }
    weeks.push({ days })
    cursor = addDaysToIsoDate(cursor, 7)
  }
  return weeks
}

/** 0 = Sunday … 6 = Saturday, from the `YYYY-MM-DD` string alone (no timezone). */
export function weekdayOfIsoDate(isoDate: string): number {
  const [year, month, day] = isoDate.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay()
}

export type WeekendKind = 'sunday' | 'saturday' | null

export function weekendKind(isoDate: string): WeekendKind {
  const weekday = weekdayOfIsoDate(isoDate)
  return weekday === 0 ? 'sunday' : weekday === 6 ? 'saturday' : null
}
