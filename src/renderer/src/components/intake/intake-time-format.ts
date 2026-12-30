function toDate(value: number | string | null | undefined): Date | null {
  if (value === null || value === undefined || value === '') {
    return null
  }
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function sameDay(left: Date, right: Date): boolean {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  )
}

/** Clock time for today, month and day plus time otherwise; '' when the value is missing. */
export function formatIntakeMoment(
  value: number | string | null | undefined,
  locale: string,
  now: Date = new Date()
): string {
  const date = toDate(value)
  if (!date) {
    return ''
  }
  const options: Intl.DateTimeFormatOptions = sameDay(date, now)
    ? { hour: '2-digit', minute: '2-digit' }
    : { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }
  return new Intl.DateTimeFormat(locale, options).format(date)
}

/** A `YYYY-MM-DD` calendar date as the locale writes it, read without a timezone shift. */
export function formatIntakeCalendarDate(date: string | undefined, locale: string): string {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return ''
  }
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    weekday: 'short',
    timeZone: 'UTC'
  }).format(new Date(`${date}T00:00:00Z`))
}

export function roundDurationSeconds(
  startedAt: number,
  finishedAt: number | undefined
): number | null {
  return finishedAt && finishedAt >= startedAt ? Math.round((finishedAt - startedAt) / 1000) : null
}
