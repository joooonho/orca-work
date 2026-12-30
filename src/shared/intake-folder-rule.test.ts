import { describe, expect, it } from 'vitest'
import {
  buildIntakeFolderSegments,
  formatIntakeWeekLabel,
  getIntakeWeek,
  INTAKE_DEFAULT_SUB_PATH_FORMAT,
  INTAKE_DEFAULT_WEEK_START_DAY,
  intakeCalendarDateFromIso,
  resolveUniqueIntakeFolderName,
  sanitizeIntakeFolderName
} from './intake-folder-rule'

const VAULT_RULE = {
  subPathFormat: INTAKE_DEFAULT_SUB_PATH_FORMAT,
  weekStartDay: INTAKE_DEFAULT_WEEK_START_DAY
}

function vaultPath(date: string, title = '제목'): string {
  return buildIntakeFolderSegments(VAULT_RULE, { date, title }).join('/')
}

describe('getIntakeWeek', () => {
  it('starts a new week on Thursday 9/3 and 9/24', () => {
    expect(formatIntakeWeekLabel(getIntakeWeek('2026-09-03', 4))).toBe('9월 3일 ~ 9월 9일')
    expect(formatIntakeWeekLabel(getIntakeWeek('2026-09-02', 4))).toBe('8월 27일 ~ 9월 2일')
    expect(formatIntakeWeekLabel(getIntakeWeek('2026-09-24', 4))).toBe('9월 24일 ~ 9월 30일')
    expect(formatIntakeWeekLabel(getIntakeWeek('2026-09-23', 4))).toBe('9월 17일 ~ 9월 23일')
    expect(formatIntakeWeekLabel(getIntakeWeek('2026-09-30', 4))).toBe('9월 24일 ~ 9월 30일')
  })

  it('files a straddling week under the month holding most of its days', () => {
    expect(getIntakeWeek('2026-09-01', 4).month).toEqual({ year: 2026, month: 8 })
    expect(getIntakeWeek('2026-07-31', 4).month).toEqual({ year: 2026, month: 8 })
    expect(getIntakeWeek('2026-12-31', 4).month).toEqual({ year: 2027, month: 1 })
  })

  it('honors another week start day', () => {
    const week = getIntakeWeek('2026-09-30', 1)
    expect(formatIntakeWeekLabel(week)).toBe('9월 28일 ~ 10월 4일')
    expect(week.month).toEqual({ year: 2026, month: 10 })
  })

  it('rejects anything but a real calendar date', () => {
    expect(() => getIntakeWeek('2026/09/03', 4)).toThrow('intake_folder_rule_invalid_date')
    expect(() => getIntakeWeek('2026-02-30', 4)).toThrow('intake_folder_rule_invalid_date')
  })
})

describe('buildIntakeFolderSegments', () => {
  it('reproduces the design example (§4-7)', () => {
    expect(vaultPath('2026-09-28', '샘플 결제 포털 SSL 인증서 교체')).toBe(
      '26년 9월 이슈/9월 24일 ~ 9월 30일/샘플 결제 포털 SSL 인증서 교체'
    )
  })

  it('matches the week folders measured in the vault around the Thursday boundaries', () => {
    expect(vaultPath('2026-09-03')).toBe('26년 9월 이슈/9월 3일 ~ 9월 9일/제목')
    expect(vaultPath('2026-09-02')).toBe('26년 8월 이슈/8월 27일 ~ 9월 2일/제목')
    expect(vaultPath('2026-09-24')).toBe('26년 9월 이슈/9월 24일 ~ 9월 30일/제목')
    expect(vaultPath('2026-09-23')).toBe('26년 9월 이슈/9월 17일 ~ 9월 23일/제목')
    expect(vaultPath('2026-08-03')).toBe('26년 8월 이슈/7월 30일 ~ 8월 5일/제목')
  })

  it('rolls into the next month and year', () => {
    expect(vaultPath('2026-10-01')).toBe('26년 10월 이슈/10월 1일 ~ 10월 7일/제목')
    expect(vaultPath('2027-01-02')).toBe('27년 1월 이슈/12월 31일 ~ 1월 6일/제목')
  })

  it('supports padded tokens and ignores empty segments', () => {
    expect(
      buildIntakeFolderSegments(
        { subPathFormat: '/{yyyy}-{MM}//{title}/', weekStartDay: 4 },
        { date: '2026-09-03', title: '제목' }
      )
    ).toEqual(['2026-09', '제목'])
  })

  it('keeps a title slash inside one segment and does not expand tokens it contains', () => {
    expect(vaultPath('2026-09-28', 'A/B 테스트 {week}')).toBe(
      '26년 9월 이슈/9월 24일 ~ 9월 30일/A B 테스트 {week}'
    )
  })
})

describe('sanitizeIntakeFolderName', () => {
  it('replaces characters no platform accepts in a name', () => {
    expect(sanitizeIntakeFolderName('사내 포털 > 배포 이슈')).toBe('사내 포털 배포 이슈')
    expect(sanitizeIntakeFolderName('a/b\\c:d*e?f"g<h>i|j')).toBe('a b c d e f g h i j')
    expect(sanitizeIntakeFolderName('줄\n바꿈\t탭')).toBe('줄 바꿈 탭')
  })

  it('strips leading and trailing dots and spaces', () => {
    expect(sanitizeIntakeFolderName('  .env 설정... ')).toBe('env 설정')
  })

  it('escapes Windows device names and falls back when nothing is left', () => {
    expect(sanitizeIntakeFolderName('CON')).toBe('CON_')
    expect(sanitizeIntakeFolderName('lpt1')).toBe('lpt1_')
    expect(sanitizeIntakeFolderName(' ?*: ')).toBe('untitled')
  })

  it('composes decomposed Hangul', () => {
    expect(sanitizeIntakeFolderName('인증서'.normalize('NFD'))).toBe('인증서')
  })

  it('caps the name at 200 bytes without splitting a character', () => {
    const name = sanitizeIntakeFolderName('가'.repeat(100))
    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(200)
    expect(name).toBe('가'.repeat(66))
  })
})

describe('resolveUniqueIntakeFolderName', () => {
  it('keeps a free name', () => {
    expect(resolveUniqueIntakeFolderName('교체', ['다른 건'])).toBe('교체')
  })

  it('appends (2) and then the next free number', () => {
    expect(resolveUniqueIntakeFolderName('교체', ['교체'])).toBe('교체 (2)')
    expect(resolveUniqueIntakeFolderName('교체', ['교체', '교체 (2)', '교체 (3)'])).toBe('교체 (4)')
  })

  it('treats case and Unicode normalization differences as the same name', () => {
    expect(resolveUniqueIntakeFolderName('SSL 교체', ['ssl 교체'])).toBe('SSL 교체 (2)')
    expect(resolveUniqueIntakeFolderName('교체', ['교체'.normalize('NFD')])).toBe('교체 (2)')
  })
})

describe('intakeCalendarDateFromIso', () => {
  it('reads the date in the offset the connector sent, not the host timezone', () => {
    expect(intakeCalendarDateFromIso('2026-09-24T00:30:00+09:00')).toBe('2026-09-24')
    expect(intakeCalendarDateFromIso('not a date')).toBeNull()
  })
})
