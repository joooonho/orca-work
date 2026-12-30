import { describe, expect, it } from 'vitest'
import type {
  WorkRoomCoverage,
  WorkRoomLoadJob,
  WorkRoomMessage,
  WorkRoomReadView,
  WorkRoomSearchView,
  WorkRoomsView
} from '../shared/work-room-types'
import {
  formatRoomCoverage,
  formatRoomMessage,
  formatWorkRoomLoadJob,
  formatWorkRoomLoadStart,
  formatWorkRoomRead,
  formatWorkRoomSearch,
  formatWorkRooms,
  WORK_ROOM_TEXT_BODY_LIMIT
} from './work-room-format'

const COVERAGE: WorkRoomCoverage = {
  from: '2026-10-05T08:30:00+09:00',
  to: '2026-10-12T15:00:00+09:00',
  count: 182,
  reachedPortalEnd: false
}

function msg(
  id: number,
  at: string,
  sender: string,
  text: string,
  extra: Partial<WorkRoomMessage> = {}
) {
  return {
    id: String(id),
    at: `2026-${at.replace(' ', 'T')}:00+09:00`,
    senderSeq: 7,
    sender,
    mine: false,
    text,
    ...extra
  }
}

const SYNCED = { status: 'synced', added: { newer: 2, older: 0 }, durationMs: 800 } as const
const GROUP_ROOM = { ref: 'group-88123', label: '샘플 결제 포털 TF', kind: 'group' } as const
const DIRECT_ROOM = { ref: 'direct-2291', label: '김민수', kind: 'direct' } as const

describe('room message lines', () => {
  it('prints id, KST time, and sender, with (me) and (본문 없음)', () => {
    expect(
      formatRoomMessage(msg(88201, '10-02 09:11', '김민수', '인증서가 만료됩니다'), 'group-88123')
    ).toBe('88201 10-02 09:11 김민수: 인증서가 만료됩니다')
    expect(
      formatRoomMessage(msg(88202, '10-02 09:15', '나', '확인했습니다', { mine: true }), 'g')
    ).toBe('88202 10-02 09:15 (me): 확인했습니다')
    expect(formatRoomMessage(msg(88203, '10-02 09:16', '김민수', '', { empty: true }), 'g')).toBe(
      '88203 10-02 09:16 김민수: (본문 없음)'
    )
    expect(formatRoomMessage({ ...msg(9, '10-02 09:16', '?', '시각 없음'), at: null }, 'g')).toBe(
      '9 ??-?? ??:?? ?: 시각 없음'
    )
    expect(formatRoomMessage(msg(10, '10-02 09:17', '김민수', '첫 줄\n둘째 줄'), 'g')).toBe(
      '10 10-02 09:17 김민수: 첫 줄\n      둘째 줄'
    )
  })

  it('prints an attachment as its kind, size, and name, and a join or leave as a short event', () => {
    const png = { name: 'Daily_Meal_20261023.png', size: 12978, ext: 'png', image: true }
    const xlsx = { name: '견적서.xlsx', size: 1258291, ext: 'xlsx', image: false }
    expect(
      formatRoomMessage(msg(1, '10-23 07:51', '알봇3', png.name, { attachment: png }), 'g')
    ).toBe('1 10-23 07:51 알봇3: [이미지 13KB] Daily_Meal_20261023.png')
    expect(
      formatRoomMessage(msg(2, '10-23 07:52', '김민수', xlsx.name, { attachment: xlsx }), 'g')
    ).toBe('2 10-23 07:52 김민수: [파일 1.2MB] 견적서.xlsx')
    expect(
      formatRoomMessage(
        msg(3, '10-23 07:53', '김민수', '', { empty: true, event: 'ROOMLEAVE' }),
        'g'
      )
    ).toBe('3 10-23 07:53 김민수: (퇴장)')
    expect(formatRoomMessage(msg(4, '10-23 07:54', '이서연', '', { event: 'ROOMJOIN' }), 'g')).toBe(
      '4 10-23 07:54 이서연: (입장)'
    )
    expect(
      formatRoomMessage(msg(5, '10-23 07:55', '이서연', '', { event: 'ROOMKICKOUT' }), 'g')
    ).toBe('5 10-23 07:55 이서연: (강제 퇴장)')
  })

  it('cuts a body past 2,000 characters in text output and names the command for the full text', () => {
    const long = '가'.repeat(WORK_ROOM_TEXT_BODY_LIMIT + 1)
    const exact = '나'.repeat(WORK_ROOM_TEXT_BODY_LIMIT)

    expect(formatRoomMessage(msg(88201, '10-02 09:11', '김민수', long), 'group-88123')).toBe(
      `88201 10-02 09:11 김민수: ${'가'.repeat(WORK_ROOM_TEXT_BODY_LIMIT)}…(잘림, orca work room-read --room group-88123 --around 88201 --json 으로 전문)`
    )
    expect(formatRoomMessage(msg(1, '10-02 09:11', '김민수', exact), 'g')).toBe(
      `1 10-02 09:11 김민수: ${exact}`
    )
    expect(
      formatRoomMessage(msg(88201, '10-02 09:11', '김민수', long), 'group-88123', { group: 'w1' })
    ).toContain('orca work room-read --room group-88123 --around 88201 --json --group w1 으로 전문')
  })
})

describe('room headers', () => {
  it('states the period the cache covers and whether it reaches the portal end', () => {
    expect(formatRoomCoverage(COVERAGE)).toBe('cached 2026-10-05 → 2026-10-12, 182 messages')
    expect(formatRoomCoverage({ ...COVERAGE, reachedPortalEnd: true })).toBe(
      'cached 2026-10-05 → 2026-10-12, 182 messages, reaches the oldest message the portal keeps'
    )
    expect(formatRoomCoverage({ ...COVERAGE, from: null, count: 0 })).toBe(
      'cached up to 2026-10-12, no messages'
    )
    expect(formatRoomCoverage(null)).toBe('not cached yet')
  })
})

describe('work rooms', () => {
  const view: WorkRoomsView = {
    group: { id: 'w1', name: '샘플 결제 포털 인증서', status: 'in-progress' },
    rooms: [
      {
        ...DIRECT_ROOM,
        linkedAt: 1,
        allowDirectSend: true,
        notify: 'mentions',
        notifyKeywords: ['배포', '장애'],
        coverage: { ...COVERAGE, count: 40 },
        coverageSeenAt: 2
      },
      {
        ...GROUP_ROOM,
        linkedAt: 1,
        allowDirectSend: false,
        notify: 'off',
        notifyKeywords: [],
        coverage: null,
        coverageSeenAt: null
      }
    ]
  }

  it('lists each linked room with its direct sending, its notices, its coverage, and the commands to use next', () => {
    expect(formatWorkRooms(view)).toBe(
      [
        'Work: 샘플 결제 포털 인증서 (w1)  status: in-progress',
        'Linked messenger rooms (2):',
        '  - 김민수 (direct)  room=direct-2291  direct send: on  notify: mentions  keywords: 배포,장애  cached 2026-10-05 → 2026-10-12, 40 messages',
        '  - 샘플 결제 포털 TF (group)  room=group-88123  direct send: off  notify: off  cache not read since the app started',
        'Search: orca work room-search --query <words> [--room <room>]',
        'Read:   orca work room-read --room <room> (--around <id> | --since <YYYY-MM-DD> | --before <id>)'
      ].join('\n')
    )
  })

  it('offers the same commands for a completed Work, and says when nothing is linked', () => {
    expect(formatWorkRooms({ ...view, group: { ...view.group, status: 'completed' } })).toContain(
      'Search: orca work room-search --query <words> [--room <room>]'
    )
    expect(formatWorkRooms({ ...view, rooms: [] })).toContain(
      'No messenger rooms are linked to this Work'
    )
  })
})

describe('work room-search', () => {
  const view: WorkRoomSearchView = {
    query: '인증서',
    rooms: [
      { ...GROUP_ROOM, coverage: COVERAGE, sync: SYNCED },
      {
        ...DIRECT_ROOM,
        coverage: { ...COVERAGE, count: 40 },
        sync: {
          status: 'skipped',
          reason: 'busy',
          errorKind: 'busy',
          message: '같은 방의 room-sync(pid 4242)가 돌고 있습니다'
        }
      }
    ],
    hits: [
      {
        room: 'group-88123',
        message: msg(88201, '10-10 09:11', '김민수', '인증서가 10/2 에 만료됩니다'),
        before: [msg(88199, '10-10 09:05', '이서연', '다음 주 일정 공유드립니다')],
        after: [msg(88202, '10-10 09:15', '나', '확인했습니다', { mine: true })]
      },
      {
        room: 'direct-2291',
        message: msg(51002, '10-08 18:20', '김민수', '인증서 파일 보내드립니다'),
        before: [],
        after: []
      }
    ],
    matched: 91,
    truncated: true
  }

  it('marks each match, shows its context, and says how many of the matches it shows', () => {
    expect(formatWorkRoomSearch(view)).toBe(
      [
        'Search "인증서" in 2 linked rooms: showing 2 of 91 matches, newest first',
        '[샘플 결제 포털 TF] group  room=group-88123  cached 2026-10-05 → 2026-10-12, 182 messages',
        '[김민수] direct  room=direct-2291  cached 2026-10-05 → 2026-10-12, 40 messages',
        '  catch-up skipped (busy): 같은 방의 room-sync(pid 4242)가 돌고 있습니다',
        '',
        '[샘플 결제 포털 TF] room=group-88123',
        '  88199 10-10 09:05 이서연: 다음 주 일정 공유드립니다',
        '> 88201 10-10 09:11 김민수: 인증서가 10/2 에 만료됩니다',
        '  88202 10-10 09:15 (me): 확인했습니다',
        '',
        '[김민수] room=direct-2291',
        '> 51002 10-08 18:20 김민수: 인증서 파일 보내드립니다',
        '',
        'Read around a match: orca work room-read --room <room> --around <id>',
        'More matches: narrow with --since/--until or --room, or raise --limit (max 200).'
      ].join('\n')
    )
  })

  it('names room-attach when a match or its context carries an attachment', () => {
    const file = { name: '인증서.zip', size: 2048, ext: 'zip', image: false }
    const withFile = {
      ...view,
      hits: [
        {
          ...view.hits[1],
          after: [msg(51003, '10-08 18:21', '김민수', '인증서.zip', { attachment: file })]
        }
      ]
    }
    const text = formatWorkRoomSearch(withFile)
    expect(text).toContain('  51003 10-08 18:21 김민수: [파일 2KB] 인증서.zip')
    expect(text).toContain('Attach: orca work room-attach --room <room> --id <id>')
    expect(formatWorkRoomSearch(view)).not.toContain('Attach:')
  })

  it('points at room-load when nothing matched or --since reaches before the cache', () => {
    const empty = { ...view, hits: [], matched: 0, truncated: false }
    expect(formatWorkRoomSearch(empty)).toContain(
      [
        'Search "인증서" in 2 linked rooms: no matches in the cached messages',
        '[샘플 결제 포털 TF] group  room=group-88123  cached 2026-10-05 → 2026-10-12, 182 messages'
      ].join('\n')
    )
    expect(formatWorkRoomSearch(empty).split('\n').slice(-2)).toEqual([
      'Older than the cache of group-88123? orca work room-load --room group-88123 --days 30 --wait',
      'Older than the cache of direct-2291? orca work room-load --room direct-2291 --days 30 --wait'
    ])

    const before = {
      ...view,
      rooms: [
        { ...view.rooms[0] },
        { ...view.rooms[1], coverage: { ...COVERAGE, reachedPortalEnd: true } }
      ]
    }
    // Why 42: 2026-09-01 through the last sync on 2026-10-12, both days counted.
    expect(formatWorkRoomSearch(before, { since: '2026-09-01' }).split('\n').at(-1)).toBe(
      'Older than the cache of group-88123? orca work room-load --room group-88123 --days 42 --wait'
    )
    expect(formatWorkRoomSearch(before, { since: '2026-10-06' })).not.toContain('room-load')
  })
})

describe('work room-read', () => {
  const view: WorkRoomReadView = {
    room: {
      ...GROUP_ROOM,
      coverage: COVERAGE,
      sync: {
        status: 'skipped',
        reason: 'budget',
        errorKind: 'budget',
        message:
          'Catching up took over 18 s; it goes on in the background for the next call. Showing the cached messages.'
      }
    },
    messages: [
      msg(88199, '10-10 09:05', '이서연', '다음 주 일정 공유드립니다'),
      msg(88201, '10-10 09:11', '김민수', '인증서가 10/2 에 만료됩니다'),
      msg(88202, '10-10 09:15', '나', '', { mine: true, empty: true })
    ],
    truncated: false,
    nextBefore: '88199'
  }

  it('prints the header, the messages oldest first with the --around target marked, and the Older command', () => {
    expect(formatWorkRoomRead(view, { around: '88201' })).toBe(
      [
        '[샘플 결제 포털 TF] group  room=group-88123  cached 2026-10-05 → 2026-10-12, 182 messages',
        '  catch-up skipped (budget): Catching up took over 18 s; it goes on in the background for the next call. Showing the cached messages.',
        '3 messages, 10-10 09:05 → 10-10 09:15, oldest first',
        '  88199 10-10 09:05 이서연: 다음 주 일정 공유드립니다',
        '> 88201 10-10 09:11 김민수: 인증서가 10/2 에 만료됩니다',
        '  88202 10-10 09:15 (me): (본문 없음)',
        'Older: orca work room-read --room group-88123 --before 88199'
      ].join('\n')
    )
  })

  it('names room-attach once when a printed message carries an attachment', () => {
    const png = { name: 'shot.png', size: 900, ext: 'png', image: true }
    const withFile = {
      ...view,
      messages: [
        ...view.messages,
        msg(88203, '10-10 09:16', '김민수', 'shot.png', { attachment: png })
      ]
    }
    const lines = formatWorkRoomRead(withFile, { context: { group: 'g-1' } }).split('\n')
    expect(lines).toContain('88203 10-10 09:16 김민수: [이미지 900B] shot.png')
    expect(lines.filter((line) => line.startsWith('Attach:'))).toEqual([
      'Attach: orca work room-attach --room group-88123 --id <id> --group g-1'
    ])
    expect(formatWorkRoomRead(view)).not.toContain('Attach:')
  })

  it('says how to get older messages once the cache has none', () => {
    const oldest = { ...view, room: { ...view.room, sync: SYNCED }, nextBefore: null }
    expect(formatWorkRoomRead(oldest).split('\n').at(-1)).toBe(
      'Nothing older is cached. Load more: orca work room-load --room group-88123 --days 30 --wait'
    )
    expect(
      formatWorkRoomRead({
        ...oldest,
        room: { ...oldest.room, coverage: { ...COVERAGE, reachedPortalEnd: true } }
      })
        .split('\n')
        .at(-1)
    ).toBe('Nothing older: this reaches the oldest message the portal keeps.')
    expect(
      formatWorkRoomRead({ ...oldest, room: { ...oldest.room, coverage: null }, messages: [] })
    ).toContain('The cache is empty.')
  })
})

describe('work room-load', () => {
  const job: WorkRoomLoadJob = {
    id: 'job-1',
    groupId: 'w1',
    room: GROUP_ROOM,
    days: 30,
    state: 'running',
    startedAt: 1
  }

  it('prints the job and how to wait for it', () => {
    expect(formatWorkRoomLoadStart({ job, alreadyRunning: false })).toBe(
      [
        'Loading 30 days of 샘플 결제 포털 TF (room=group-88123) in the app: job job-1',
        'Wait for it: orca work room-load --room group-88123 --days 30 --wait'
      ].join('\n')
    )
    expect(formatWorkRoomLoadStart({ job, alreadyRunning: true }, { group: 'w1' })).toContain(
      'A load of 샘플 결제 포털 TF (room=group-88123) is already running (30 days): job job-1\nWait for it: orca work room-load --room group-88123 --days 30 --wait --group w1'
    )
  })

  it('prints the result, a failure, or a load still running', () => {
    const done: WorkRoomLoadJob = {
      ...job,
      state: 'done',
      finishedAt: 2,
      result: {
        coverage: { ...COVERAGE, from: '2026-07-14T10:00:00+09:00', count: 494 },
        added: { newer: 0, older: 312 },
        durationMs: 13300
      }
    }
    expect(formatWorkRoomLoadJob(done, 14000)).toBe(
      [
        'Loaded 샘플 결제 포털 TF (room=group-88123): 312 older, 0 new in 13.3 s',
        'cached 2026-07-14 → 2026-10-12, 494 messages'
      ].join('\n')
    )
    expect(
      formatWorkRoomLoadJob(
        {
          ...job,
          state: 'failed',
          failure: { reason: 'auth-required', errorKind: 'auth-required', message: 'Log in again.' }
        },
        1000
      )
    ).toBe(
      'room-load of 샘플 결제 포털 TF (room=group-88123) failed: auth-required (auth-required): Log in again.'
    )
    expect(formatWorkRoomLoadJob(job, 600000)).toContain(
      'Still loading 샘플 결제 포털 TF (room=group-88123) after 600 s'
    )
  })
})
