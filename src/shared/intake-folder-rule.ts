import type { IntakeFolderRule, IntakeWeekday } from './intake-types'

/** The user's vault layout, measured 2026-09-28: `26년 9월 이슈/9월 24일 ~ 9월 30일/<title>`. */
export const INTAKE_DEFAULT_SUB_PATH_FORMAT = '{yy}년 {M}월 이슈/{week}/{title}'
/** Thursday: the vault's weeks start on 9/3, 9/10, 9/17, 9/24. */
export const INTAKE_DEFAULT_WEEK_START_DAY: IntakeWeekday = 4

const DAY_MS = 24 * 60 * 60 * 1000
const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const ISO_DATE_PREFIX = /^(\d{4}-\d{2}-\d{2})T/
const FORMAT_TOKEN = /\{(yyyy|yy|MM|M|week|title)\}/g
// Why: Windows rejects these in names; macOS/Linux reject `/`. One set keeps a vault portable.
const UNSAFE_NAME_CHARACTERS = /[/\\:*?"<>|\p{Cc}]/gu
const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i
// Why: APFS/ext4 cap a name at 255 bytes; leave room for a " (n)" suffix.
const MAX_NAME_BYTES = 200
const UNTITLED_FOLDER_NAME = 'untitled'

export type IntakeCalendarDate = { year: number; month: number; day: number }

export type IntakeWeek = {
  start: IntakeCalendarDate
  end: IntakeCalendarDate
  /** The month holding most of the week's days; the vault files a straddling week there. */
  month: { year: number; month: number }
}

function toCalendarDate(utcMs: number): IntakeCalendarDate {
  const date = new Date(utcMs)
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() }
}

function parseCalendarDate(value: string): number {
  const match = CALENDAR_DATE.exec(value)
  if (!match) {
    throw new Error('intake_folder_rule_invalid_date')
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const utcMs = Date.UTC(year, month - 1, day)
  const roundTrip = toCalendarDate(utcMs)
  if (roundTrip.month !== month || roundTrip.day !== day) {
    throw new Error('intake_folder_rule_invalid_date')
  }
  return utcMs
}

/** The sender's calendar date, read from the offset the ISO string carries rather than this machine's timezone. */
export function intakeCalendarDateFromIso(isoDateTime: string): string | null {
  return ISO_DATE_PREFIX.exec(isoDateTime)?.[1] ?? null
}

/** `date` is `YYYY-MM-DD`; computed in UTC so the result never depends on the host timezone. */
export function getIntakeWeek(date: string, weekStartDay: IntakeWeekday): IntakeWeek {
  const utcMs = parseCalendarDate(date)
  const offset = (new Date(utcMs).getUTCDay() - weekStartDay + 7) % 7
  const startMs = utcMs - offset * DAY_MS
  const middle = toCalendarDate(startMs + 3 * DAY_MS)
  return {
    start: toCalendarDate(startMs),
    end: toCalendarDate(startMs + 6 * DAY_MS),
    month: { year: middle.year, month: middle.month }
  }
}

export function formatIntakeWeekLabel(week: IntakeWeek): string {
  return `${week.start.month}월 ${week.start.day}일 ~ ${week.end.month}월 ${week.end.day}일`
}

function truncateToBytes(value: string, maxBytes: number): string {
  const encoder = new TextEncoder()
  let result = ''
  let bytes = 0
  for (const character of value) {
    bytes += encoder.encode(character).length
    if (bytes > maxBytes) {
      break
    }
    result += character
  }
  return result
}

/** Makes one path segment safe on macOS, Linux, and Windows. */
export function sanitizeIntakeFolderName(name: string): string {
  let sanitized = name
    .normalize('NFC')
    .replace(UNSAFE_NAME_CHARACTERS, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
  sanitized = truncateToBytes(sanitized, MAX_NAME_BYTES)
    // Why: a leading dot hides the folder; Windows drops trailing dots and spaces.
    .replace(/^[.\s]+/u, '')
    .replace(/[.\s]+$/u, '')
  if (!sanitized) {
    return UNTITLED_FOLDER_NAME
  }
  return WINDOWS_RESERVED_NAME.test(sanitized) ? `${sanitized}_` : sanitized
}

/** Appends ` (2)`, ` (3)`, … until the name is free; compares NFC and case-insensitively like APFS and NTFS do. */
export function resolveUniqueIntakeFolderName(
  name: string,
  existingNames: Iterable<string>
): string {
  const taken = new Set<string>()
  for (const existing of existingNames) {
    taken.add(existing.normalize('NFC').toLowerCase())
  }
  const isTaken = (candidate: string): boolean =>
    taken.has(candidate.normalize('NFC').toLowerCase())
  if (!isTaken(name)) {
    return name
  }
  let suffix = 2
  while (isTaken(`${name} (${suffix})`)) {
    suffix += 1
  }
  return `${name} (${suffix})`
}

/** Relative segments under `rule.baseFolder`; the caller joins them and de-duplicates the last one. */
export function buildIntakeFolderSegments(
  rule: Pick<IntakeFolderRule, 'subPathFormat' | 'weekStartDay'>,
  input: { date: string; title: string }
): string[] {
  const week = getIntakeWeek(input.date, rule.weekStartDay)
  const tokens: Record<string, string> = {
    yyyy: String(week.month.year),
    yy: String(week.month.year % 100).padStart(2, '0'),
    MM: String(week.month.month).padStart(2, '0'),
    M: String(week.month.month),
    week: formatIntakeWeekLabel(week),
    title: input.title
  }
  return rule.subPathFormat
    .split('/')
    .filter((segment) => segment.trim().length > 0)
    .map((segment) =>
      sanitizeIntakeFolderName(segment.replace(FORMAT_TOKEN, (_match, key: string) => tokens[key]))
    )
}
