import { describe, expect, it } from 'vitest'
import {
  findIntakeDuplicates,
  intakeTitlesOverlap,
  normalizeIntakeTitle,
  type IntakeMatchTarget
} from './intake-title-match'

// Duplicate title variations with date/time suffixes.
const PORTAL_PATCH_DUPLICATES = [
  'Portal 패치 작업 일정 확인',
  'Portal 패치 작업 일정 확인 (09월 10일 오후 12시 10분)',
  'Portal 패치 작업 일정 확인 (2026-09-10 오후 12시 10분)',
  'Portal 패치 작업 일정 확인 (2026년 09월 10일 오후 12시 10분)',
  'Portal 패치 일정 확인 (09/10 오후 12시 10분)'
] as const
const PORTAL_PATCH_DATE = '2026-09-10'
const PORTAL_PATCH_TIME = '12:10'

describe('normalizeIntakeTitle', () => {
  it('reduces the four date-suffixed rewordings to the bare title', () => {
    const [bare, ...suffixed] = PORTAL_PATCH_DUPLICATES.slice(0, 4)
    expect(normalizeIntakeTitle(bare)).toBe('portal패치작업일정확인')
    for (const title of suffixed) {
      expect(normalizeIntakeTitle(title)).toBe('portal패치작업일정확인')
    }
  })

  it('strips brackets and punctuation but keeps their content', () => {
    expect(normalizeIntakeTitle('[ehr] 개발 서버 접속 정보')).toBe('ehr개발서버접속정보')
    expect(normalizeIntakeTitle('포털, 샘플 결제 포털 인증서 교체')).toBe(
      '포털샘플결제포털인증서교체'
    )
    expect(normalizeIntakeTitle('「샘플 포털」 인증서（교체）')).toBe('샘플포털인증서교체')
  })

  it('strips date phrases with a weekday and clock times without eating durations', () => {
    expect(normalizeIntakeTitle('인증서 만료 10월 2일(금)')).toBe('인증서만료')
    expect(normalizeIntakeTitle('인증서 만료 10/2 (금)')).toBe('인증서만료')
    expect(normalizeIntakeTitle('배포 2026.10.02 14:30')).toBe('배포')
    expect(normalizeIntakeTitle('회의 3시까지')).toBe('회의까지')
    expect(normalizeIntakeTitle('24시간 모니터링')).toBe('24시간모니터링')
    expect(normalizeIntakeTitle('C8시스템 점검')).toBe('c8시스템점검')
  })

  it('keeps version numbers that only look like dates', () => {
    expect(normalizeIntakeTitle('Acme 3.0 이관')).toBe('acme30이관')
  })
})

describe('intakeTitlesOverlap', () => {
  it('treats containment as the same request', () => {
    expect(
      intakeTitlesOverlap('샘플 결제 포털 인증서 교체', '포털, 샘플 결제 포털 인증서 교체')
    ).toBe(true)
  })

  it('does not match a short remainder contained everywhere', () => {
    expect(intakeTitlesOverlap('확인', 'Portal 패치 작업 일정 확인')).toBe(false)
    expect(intakeTitlesOverlap('확인', '확인')).toBe(true)
  })

  it('does not match a title that is only a date', () => {
    expect(intakeTitlesOverlap('09/10', '2026-09-10')).toBe(false)
  })

  it('does not match different requests', () => {
    expect(intakeTitlesOverlap('로그 수집 주기 확인', '이미지 취약점 조치')).toBe(false)
  })
})

describe('findIntakeDuplicates', () => {
  function target(
    id: string,
    title: string,
    extra: Partial<IntakeMatchTarget> = {}
  ): IntakeMatchTarget {
    return { kind: 'schedule-item', id, title, ...extra }
  }

  it('folds the five measured Portal patch duplicates into one request', () => {
    const registered: IntakeMatchTarget[] = []
    for (const [index, title] of PORTAL_PATCH_DUPLICATES.entries()) {
      const subject = { title, date: PORTAL_PATCH_DATE, time: PORTAL_PATCH_TIME }
      if (findIntakeDuplicates(subject, registered).length === 0) {
        registered.push(target(`item-${index}`, title, { date: subject.date, time: subject.time }))
      }
    }
    expect(registered.map((entry) => entry.title)).toEqual([PORTAL_PATCH_DUPLICATES[0]])
  })

  it('matches the first four by title and the dropped-word variant only by date and time', () => {
    const original = target('item-0', PORTAL_PATCH_DUPLICATES[0], {
      date: PORTAL_PATCH_DATE,
      time: PORTAL_PATCH_TIME
    })
    for (const title of PORTAL_PATCH_DUPLICATES.slice(1, 4)) {
      expect(
        findIntakeDuplicates({ title, date: PORTAL_PATCH_DATE, time: PORTAL_PATCH_TIME }, [
          original
        ])
      ).toEqual([{ target: original, basis: 'title' }])
    }
    expect(
      findIntakeDuplicates(
        { title: PORTAL_PATCH_DUPLICATES[4], date: PORTAL_PATCH_DATE, time: PORTAL_PATCH_TIME },
        [original]
      )
    ).toEqual([{ target: original, basis: 'date-time' }])
  })

  it('needs both date and time to suspect a different title', () => {
    const lunch = target('item-1', '점심 약속', { date: '2026-09-10', time: '12:10' })
    const allDay = target('item-2', '점심 약속', { date: '2026-09-10' })
    expect(
      findIntakeDuplicates({ title: '보안 점검', date: '2026-09-10', time: '12:10' }, [lunch])
    ).toHaveLength(1)
    expect(
      findIntakeDuplicates({ title: '보안 점검', date: '2026-09-10', time: '15:00' }, [lunch])
    ).toHaveLength(0)
    expect(findIntakeDuplicates({ title: '보안 점검', date: '2026-09-10' }, [allDay])).toHaveLength(
      0
    )
  })

  it('lists title matches before clock-only suspicions', () => {
    const sameClock = target('item-1', '점심 약속', { date: '2026-10-02', time: '09:00' })
    const sameTitle = target('work-1', '샘플 결제 포털 인증서 교체', { kind: 'work' })
    const matches = findIntakeDuplicates(
      { title: '샘플 결제 포털 인증서 교체', date: '2026-10-02', time: '09:00' },
      [sameClock, sameTitle]
    )
    expect(matches.map((match) => [match.target.id, match.basis])).toEqual([
      ['work-1', 'title'],
      ['item-1', 'date-time']
    ])
  })
})
