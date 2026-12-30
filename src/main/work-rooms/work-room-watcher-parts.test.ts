import { describe, expect, it, vi } from 'vitest'
import type { WorkRoomSendRecord } from '../../shared/work-room-send-types'
import { createWorkRoomWatcher, roomEcho, watchedRooms } from './create-work-room-watcher'
import { formatRoomNotice, mentionsAny } from './work-room-notice'
import { WorkRoomCursorStore } from './work-room-watch-cursors'

const room = {
  connectorId: 'portal-connector',
  source: 'messenger',
  kind: 'group' as const,
  ref: 'group-1',
  label: 'Ops',
  fetchKey: 'k1',
  allowDirectSend: false,
  linkedAt: 1
}

function store() {
  return {
    getProjectGroups: () =>
      [
        {
          id: 'g1',
          linkedSources: [
            room,
            { ...room, ref: 'group-2', fetchKey: 'k2' },
            { ...room, ref: 'x', connectorId: 'other' }
          ]
        }
      ] as never,
    getIntakeSettings: () => ({ connectorId: 'portal-connector' }) as never,
    getWorkRoomSends: () => [] as WorkRoomSendRecord[]
  }
}

function grants(byRoom: Record<string, string[]> = {}) {
  return {
    sweep: vi.fn(),
    receivers: vi.fn(({ roomRef }: { roomRef: string }) =>
      (byRoom[roomRef] ?? []).map((id) => ({ grant: { id } as never, resolved: {} as never }))
    )
  }
}

describe('room watcher parts', () => {
  it('watches only rooms someone is granted on, after ending what ran out', () => {
    const g = grants({ 'group-1': ['a', 'b'], x: ['c'] })

    const watched = watchedRooms(store(), g)

    expect(g.sweep).toHaveBeenCalledTimes(1)
    expect(watched).toHaveLength(1)
    expect(watched[0]).toMatchObject({ groupId: 'g1', room })
    expect(watched[0].receivers.map((r) => r.grant.id)).toEqual(['a', 'b'])
    expect(g.receivers).toHaveBeenCalledWith({
      workId: 'g1',
      connectorId: 'portal-connector',
      roomRef: 'group-2'
    })
  })

  it('builds the echo guard from attempted sends of that room only', () => {
    const send = (over: Partial<WorkRoomSendRecord>): WorkRoomSendRecord =>
      ({
        workId: 'g1',
        room: { ref: 'group-1' },
        text: 'hi',
        editedText: null,
        sentText: '[AI 작성]\nhi',
        attemptedAt: 1,
        portal: { messageId: '42' },
        ...over
      }) as WorkRoomSendRecord
    const echo = roomEcho(
      [
        send({}),
        send({ attemptedAt: null, portal: { messageId: '7' } as never }),
        send({ workId: 'g2', portal: { messageId: '8' } as never })
      ],
      'g1',
      'group-1'
    )
    expect([...echo.ids]).toEqual(['42'])
    expect(echo.texts.has('[AI 작성] hi')).toBe(true)
  })

  it('delivers through the existing orchestration calls', () => {
    const insertMessage = vi.fn(() => ({ type: 'status' }))
    const runtime = {
      getOrchestrationDb: () => ({ insertMessage }),
      deliverPendingMessagesForHandle: vi.fn(),
      notifyMessageArrived: vi.fn()
    }
    let captured:
      | ((n: { from: string; to: string; subject: string; body: string }) => void)
      | null = null
    const watcher = createWorkRoomWatcher({
      store: store(),
      rooms: { recent: vi.fn() },
      grants: grants(),
      runtime: runtime as never,
      userDataDir: '/tmp/orca-watch-test',
      isForeground: () => true
    })
    captured = (watcher as unknown as { deps: { deliver: typeof captured } }).deps.deliver
    captured!({ from: 'room:group-1', to: 'term_pm', subject: 's', body: 'b' })
    expect(insertMessage).toHaveBeenCalledWith({
      from: 'room:group-1',
      to: 'term_pm',
      subject: 's',
      body: 'b',
      type: 'status',
      priority: 'normal'
    })
    expect(runtime.deliverPendingMessagesForHandle).toHaveBeenCalledWith('term_pm')
    expect(runtime.notifyMessageArrived).toHaveBeenCalledWith('term_pm', 'status')
  })

  it('persists room and receiver cursors and survives a corrupt file', () => {
    const files = new Map<string, string>()
    const io = {
      read: (p: string) => files.get(p) ?? null,
      write: (p: string, t: string) => void files.set(p, t)
    }
    const first = new WorkRoomCursorStore('/c.json', io)
    first.setRoom('a', { lastId: '9', lastAt: null, userName: 'Lee' })
    first.setReceiver('a#g1', { lastId: '8', lastAt: null })
    const again = new WorkRoomCursorStore('/c.json', io)
    expect(again.getRoom('a')).toEqual({ lastId: '9', lastAt: null, userName: 'Lee' })
    expect(again.getReceiver('a#g1')).toEqual({ lastId: '8', lastAt: null })
    again.retainReceivers(new Set())
    expect(new WorkRoomCursorStore('/c.json', io).getReceiver('a#g1')).toBeUndefined()
    files.set('/c.json', '{not json')
    expect(new WorkRoomCursorStore('/c.json', io).getRoom('a')).toBeUndefined()
  })

  it('moves the old one-cursor-per-room file to the new format, keeping each room as read', () => {
    const files = new Map<string, string>([
      [
        '/c.json',
        JSON.stringify({
          'portal-connector:k1': {
            lastId: 41,
            lastAt: '2026-11-16T10:00:00+09:00',
            userName: 'Lee'
          },
          junk: { lastId: 'x' }
        })
      ]
    ])
    const io = {
      read: (p: string) => files.get(p) ?? null,
      write: (p: string, t: string) => void files.set(p, t)
    }

    const store = new WorkRoomCursorStore('/c.json', io)

    expect(store.getRoom('portal-connector:k1')).toMatchObject({ lastId: '41', userName: 'Lee' })
    // Why (36 decision 5): the old cursor was the guessed PM's; no receiver inherits it.
    expect(store.getReceiver('portal-connector:k1')).toBeUndefined()
    expect(JSON.parse(files.get('/c.json')!)).toEqual({
      version: 2,
      rooms: {
        'portal-connector:k1': {
          lastId: '41',
          lastAt: '2026-11-16T10:00:00+09:00',
          userName: 'Lee'
        }
      },
      receivers: {}
    })
  })

  it('matches mentions case-insensitively and ignores one-letter words', () => {
    expect(mentionsAny('ping LEE please', ['lee'])).toBe(true)
    expect(mentionsAny('a b c', ['a'])).toBe(false)
  })

  it('caps the listed lines and marks attachments', () => {
    const messages = Array.from({ length: 10 }, (_, i) => ({
      id: String(i),
      at: null,
      senderSeq: null,
      sender: 'Kim',
      mine: false,
      text: '',
      empty: true as const
    }))
    const { body } = formatRoomNotice({
      groupId: 'g',
      room: { ref: 'r', label: '' },
      messages,
      since: '2026-10-20'
    })
    expect(body).toContain('(+2 earlier)')
    expect(body).toContain('- Kim: (본문 없음)')
  })

  it('keeps the no-posting rule for read, and gives a send grant its job and reply command (36)', () => {
    const base = {
      groupId: 'g1',
      room: { ref: 'direct-2291', label: '김민수' },
      messages: [
        { id: '1', at: null, senderSeq: null, sender: 'Park', mine: false, text: '언제요?' }
      ],
      since: '2026-11-16'
    }

    const read = formatRoomNotice({ ...base, grant: { level: 'read', purpose: null } }).body
    const watching = formatRoomNotice({
      ...base,
      grant: { level: 'read', purpose: '배포 일정 확인' }
    }).body
    const send = formatRoomNotice({
      ...base,
      grant: { level: 'send', purpose: '김민수 님과 배포 일정을 정한다' }
    }).body

    expect(formatRoomNotice(base).body).toContain('Do not post to the room unless the user asks.')
    expect(read).toContain('Do not post to the room unless the user asks.')
    expect(watching).toContain('The user asked you to follow this room for: 배포 일정 확인')
    expect(send).not.toContain('Do not post')
    expect(send).toContain('Your job in this room (from the user): 김민수 님과 배포 일정을 정한다')
    expect(send).toContain(
      'Reply: orca work room-send --room direct-2291 --text-file <path> --group g1'
    )
    expect(send).toContain('ask the user')
  })
})
