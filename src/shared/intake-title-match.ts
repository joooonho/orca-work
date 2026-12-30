import type { IntakeDuplicateBasis, IntakeDuplicateTargetKind } from './intake-types'

const WEEKDAY_SUFFIX = String.raw`(?:\s*\([월화수목금토일]\)|\s*[월화수목금토일]요일)?`

// Why: order matters — full dates go before the bare M/D and time patterns they contain.
const DATE_TIME_PATTERNS: readonly RegExp[] = [
  new RegExp(String.raw`(?<!\d)\d{4}[-./]\d{1,2}[-./]\d{1,2}(?!\d)${WEEKDAY_SUFFIX}`, 'gu'),
  new RegExp(
    String.raw`(?<!\d)(?:\d{2,4}\s*년\s*)?\d{1,2}\s*월\s*\d{1,2}\s*일${WEEKDAY_SUFFIX}`,
    'gu'
  ),
  new RegExp(String.raw`(?<!\d)\d{1,2}/\d{1,2}(?!\d)${WEEKDAY_SUFFIX}`, 'gu'),
  /(?:오전|오후)?\s*(?<!\d)\d{1,2}:\d{2}(?!\d)/gu,
  /(?:오전|오후)\s*\d{1,2}\s*시(?:\s*\d{1,2}\s*분|\s*반)?/gu,
  /(?<!\d)\d{1,2}\s*시\s*\d{1,2}\s*분/gu,
  // Why: a bare "N시" is a time only before a particle or non-Hangul; "24시간"/"C8시스템" are not.
  /(?<!\d)\d{1,2}시(?=까지|부터|쯤|경|[^가-힣]|$)/gu
]

const PUNCTUATION_AND_SYMBOLS = /[\p{P}\p{S}]/gu
const WHITESPACE = /\s+/gu

/** Why: a 1–3 character remainder ("확인") is contained in almost every title. */
export const INTAKE_TITLE_MIN_CONTAINMENT_LENGTH = 4

/** Drops whitespace, brackets and other punctuation, and date/time phrases so rewordings compare equal. */
export function normalizeIntakeTitle(title: string): string {
  let normalized = title.normalize('NFKC').toLowerCase()
  for (const pattern of DATE_TIME_PATTERNS) {
    normalized = normalized.replace(pattern, ' ')
  }
  return normalized.replace(PUNCTUATION_AND_SYMBOLS, '').replace(WHITESPACE, '')
}

/** True when one normalized title contains the other (§4-5, layer 3). */
export function intakeTitlesOverlap(left: string, right: string): boolean {
  const a = normalizeIntakeTitle(left)
  const b = normalizeIntakeTitle(right)
  if (!a || !b) {
    return false
  }
  if (a === b) {
    return true
  }
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a]
  return shorter.length >= INTAKE_TITLE_MIN_CONTAINMENT_LENGTH && longer.includes(shorter)
}

export type IntakeMatchSubject = {
  title: string
  /** `YYYY-MM-DD`. */
  date?: string
  /** `HH:mm`. */
  time?: string
}

export type IntakeMatchTarget = IntakeMatchSubject & {
  kind: IntakeDuplicateTargetKind
  id: string
}

export type IntakeDuplicateMatch = {
  target: IntakeMatchTarget
  basis: IntakeDuplicateBasis
}

/** Why: a date alone is too coarse — many unrelated items share a day, few share a minute. */
function sameDateAndTime(left: IntakeMatchSubject, right: IntakeMatchSubject): boolean {
  return Boolean(left.date && left.time && left.date === right.date && left.time === right.time)
}

/** Title matches first (stronger than a same-minute suspicion); order within a basis is the caller's. */
export function findIntakeDuplicates(
  subject: IntakeMatchSubject,
  targets: readonly IntakeMatchTarget[]
): IntakeDuplicateMatch[] {
  const byTitle: IntakeDuplicateMatch[] = []
  const byDateTime: IntakeDuplicateMatch[] = []
  for (const target of targets) {
    if (intakeTitlesOverlap(subject.title, target.title)) {
      byTitle.push({ target, basis: 'title' })
    } else if (sameDateAndTime(subject, target)) {
      byDateTime.push({ target, basis: 'date-time' })
    }
  }
  return [...byTitle, ...byDateTime]
}
