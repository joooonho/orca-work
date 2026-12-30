import { describe, expect, it } from 'vitest'
import {
  decideIntakeReview,
  DEFAULT_INTAKE_REVIEW_SETTINGS,
  getIntakeReviewReasons,
  type IntakeReviewInput,
  type IntakeReviewSettings
} from './intake-review-policy'

// Scenario A of §2-2: a 1:1 request with a grounded deadline and high confidence.
const CONFIDENT: IntakeReviewInput = {
  kind: 'work',
  due: { date: '2026-10-02', phrase: '이번 주 안에' },
  confidence: 'high',
  origin: { roomKind: 'direct', roomRef: 'direct-1802' },
  isDuplicate: false
}

const AUTO_CONFIDENT: IntakeReviewSettings = {
  ...DEFAULT_INTAKE_REVIEW_SETTINGS,
  level: 'auto-confident'
}

describe('getIntakeReviewReasons', () => {
  it('finds nothing wrong with a confident candidate', () => {
    expect(getIntakeReviewReasons(CONFIDENT, AUTO_CONFIDENT)).toEqual([])
  })

  it('reports every failed condition in display order', () => {
    expect(
      getIntakeReviewReasons(
        {
          kind: 'item',
          due: { date: '2026-10-02', phrase: '  ' },
          confidence: 'medium',
          origin: { roomKind: 'group', roomRef: 'group-7' },
          isDuplicate: true
        },
        AUTO_CONFIDENT
      )
    ).toEqual(['duplicate', 'group-room', 'ungrounded-date', 'low-confidence'])
  })

  it('lets a room the user allowed pass the 1:1 condition', () => {
    const groupRoom = { ...CONFIDENT, origin: { roomKind: 'group', roomRef: 'group-7' } } as const
    expect(getIntakeReviewReasons(groupRoom, AUTO_CONFIDENT)).toEqual(['group-room'])
    expect(getIntakeReviewReasons(groupRoom, { autoRegisterRoomRefs: ['group-7'] })).toEqual([])
  })

  it('treats a notice room like a group unless allowed', () => {
    for (const roomKind of ['group', 'notice'] as const) {
      const room = { ...CONFIDENT, origin: { roomKind, roomRef: 'room-3' } }
      expect(getIntakeReviewReasons(room, AUTO_CONFIDENT)).toEqual(['group-room'])
      expect(getIntakeReviewReasons(room, { autoRegisterRoomRefs: ['room-3'] })).toEqual([])
    }
  })

  it('reviews mail under its own reason unless the mailbox is allowed', () => {
    const mail = {
      ...CONFIDENT,
      origin: { roomKind: 'mailbox', roomRef: 'mailbox-Inbox' }
    } as const
    expect(getIntakeReviewReasons(mail, AUTO_CONFIDENT)).toEqual(['mailbox'])
    expect(getIntakeReviewReasons(mail, { autoRegisterRoomRefs: ['mailbox-Inbox'] })).toEqual([])
    expect(decideIntakeReview(mail, AUTO_CONFIDENT)).toEqual({
      action: 'review',
      reviewReasons: ['mailbox']
    })
  })

  it('accepts an undated Work but not a dated one without its source phrase', () => {
    expect(getIntakeReviewReasons({ ...CONFIDENT, due: undefined }, AUTO_CONFIDENT)).toEqual([])
    expect(
      getIntakeReviewReasons(
        { ...CONFIDENT, due: { date: '2026-10-02', phrase: '' } },
        AUTO_CONFIDENT
      )
    ).toEqual(['ungrounded-date'])
  })

  it('requires a grounded date on an item', () => {
    expect(
      getIntakeReviewReasons({ ...CONFIDENT, kind: 'item', due: undefined }, AUTO_CONFIDENT)
    ).toEqual(['ungrounded-date'])
  })

  it('counts anything below high as low confidence', () => {
    expect(getIntakeReviewReasons({ ...CONFIDENT, confidence: 'medium' }, AUTO_CONFIDENT)).toEqual([
      'low-confidence'
    ])
    expect(getIntakeReviewReasons({ ...CONFIDENT, confidence: 'low' }, AUTO_CONFIDENT)).toEqual([
      'low-confidence'
    ])
  })
})

describe('decideIntakeReview', () => {
  it('defaults to confirm-all, which reviews even a confident candidate', () => {
    expect(DEFAULT_INTAKE_REVIEW_SETTINGS.level).toBe('confirm-all')
    expect(decideIntakeReview(CONFIDENT, DEFAULT_INTAKE_REVIEW_SETTINGS)).toEqual({
      action: 'review',
      reviewReasons: []
    })
  })

  it('registers only a candidate meeting all four conditions at auto-confident', () => {
    expect(decideIntakeReview(CONFIDENT, AUTO_CONFIDENT)).toEqual({
      action: 'register',
      reviewReasons: []
    })
    // Scenario B of §2-2: the title overlaps an existing Work.
    expect(decideIntakeReview({ ...CONFIDENT, isDuplicate: true }, AUTO_CONFIDENT)).toEqual({
      action: 'review',
      reviewReasons: ['duplicate']
    })
  })

  it('registers everything at auto-all but still reports the reasons', () => {
    expect(
      decideIntakeReview(
        { ...CONFIDENT, confidence: 'low', isDuplicate: true },
        { ...DEFAULT_INTAKE_REVIEW_SETTINGS, level: 'auto-all' }
      )
    ).toEqual({ action: 'register', reviewReasons: ['duplicate', 'low-confidence'] })
  })

  it('never registers an undated item, at any level', () => {
    const undated = { ...CONFIDENT, kind: 'item', due: undefined } as const
    for (const level of ['confirm-all', 'auto-confident', 'auto-all'] as const) {
      expect(decideIntakeReview(undated, { ...DEFAULT_INTAKE_REVIEW_SETTINGS, level })).toEqual({
        action: 'review',
        reviewReasons: ['ungrounded-date']
      })
    }
  })

  it('drops an undated item when the setting says so', () => {
    expect(
      decideIntakeReview(
        { ...CONFIDENT, kind: 'item', due: undefined },
        { ...AUTO_CONFIDENT, undatedItem: 'exclude' }
      )
    ).toEqual({
      action: 'exclude',
      reviewReasons: ['ungrounded-date'],
      excludedReason: 'undated-item'
    })
  })
})
