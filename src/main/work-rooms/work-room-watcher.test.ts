import { describe, expect, it, vi } from 'vitest'
import type { WorkLinkedSource } from '../../shared/work-linked-sources'
import type { WorkRoomGrant } from '../../shared/work-room-grants'
import type { WorkRoomMessage } from '../../shared/work-room-types'
import type { ResolvedGrantReceiver } from './work-room-grant-receivers'
import type { RoomEcho } from './work-room-notice'
import type { WorkRoomRecent } from './work-room-service'
import type { RoomCursor } from './work-room-watch-cursors'
import {
  WATCH_BACKGROUND_POLL_MS,
  WATCH_COOLDOWN_MS,
  WATCH_DAILY_CAP,
  WATCH_DEBOUNCE_MS,
  WATCH_GRANT_COOLDOWN_MS,
  WATCH_GRANT_DEBOUNCE_MS,
  WATCH_POLL_MS,
  WATCH_SEND_POLL_MS,
  WorkRoomWatcher,
  type WatchedReceiver,
  type WatchedRoom,
  type WorkRoomWatcherDeps
} from './work-room-watcher'

const ROOM: WorkLinkedSource = {
  connectorId: 'portal-connector',
  source: 'messenger',
  kind: 'group',
  ref: 'group-1',
  label: 'Ops',
  fetchKey: 'room:1',
  allowDirectSend: false,
  linkedAt: 1
}

// Why: later than every msg() time, so a receiver's first pass treats them all as history.
const GRANTED_AT = Date.parse('2026-10-20T10:00:00+09:00')

function msg(id: number, text: string, extra: Partial<WorkRoomMessage> = {}): WorkRoomMessage {
  return {
    id: String(id),
    at: `2026-10-20T09:${String(id % 60).padStart(2, '0')}:00+09:00`,
    senderSeq: null,
    sender: 'Kim',
    mine: false,
    text,
    ...extra
  }
}

function grantOf(id: string, overrides: Partial<WorkRoomGrant> = {}): WorkRoomGrant {
  return {
    id,
    workId: 'g1',
    connectorId: 'portal-connector',
    roomRef: 'group-1',
    receiver: {
      paneKey: `tab:${id}`,
      handle: `term_${id}`,
      agentSessionId: null,
      worktreeId: null
    },
    level: 'read',
    origin: 'link',
    purpose: null,
    createdAt: GRANTED_AT,
    expiresAt: null,
    ...overrides
  }
}

const live = (handle: string): ResolvedGrantReceiver => ({
  state: 'live',
  terminal: { paneKey: `tab:${handle}`, handle, worktreeId: 'folder:f1' }
})

function receiver(id: string, overrides: Partial<WorkRoomGrant> = {}): WatchedReceiver {
  return { grant: grantOf(id, overrides), resolved: live(`term_${id}`) }
}

function setup(
  options: {
    room?: Partial<WorkLinkedSource>
    receivers?: WatchedReceiver[]
    echo?: RoomEcho
    foreground?: boolean
  } = {}
) {
  let now = Date.parse('2026-10-20T00:00:00Z')
  let messages: WorkRoomMessage[] = []
  let failure: Extract<WorkRoomRecent, { ok: false }> | null = null
  const rooms = new Map<string, RoomCursor>()
  const receivers = new Map<string, RoomCursor>()
  const deliver = vi.fn()
  const wake = vi.fn()
  const recent = vi.fn(
    async (): Promise<WorkRoomRecent> => (failure ? failure : { ok: true, messages })
  )
  const state = {
    watched: [
      {
        groupId: 'g1',
        room: { ...ROOM, ...options.room },
        receivers: options.receivers ?? [receiver('pm')]
      }
    ] as WatchedRoom[]
  }
  const deps: WorkRoomWatcherDeps = {
    listRooms: () => state.watched,
    recent,
    echo: () => options.echo ?? { ids: new Set(), texts: new Set() },
    deliver,
    wake,
    cursors: {
      getRoom: (k) => rooms.get(k),
      setRoom: (k, c) => rooms.set(k, c),
      getReceiver: (k) => receivers.get(k),
      setReceiver: (k, c) => receivers.set(k, c),
      retainReceivers: (keep) => {
        for (const key of receivers.keys()) {
          if (!keep.has(key)) {
            receivers.delete(key)
          }
        }
      }
    },
    isForeground: () => options.foreground ?? true,
    now: () => now
  }
  const watcher = new WorkRoomWatcher(deps)
  return {
    watcher,
    deliver,
    wake,
    recent,
    state,
    rooms,
    receivers,
    setMessages: (next: WorkRoomMessage[]) => (messages = next),
    fail: (next: Extract<WorkRoomRecent, { ok: false }> | null) => (failure = next),
    advance: (ms: number) => (now += ms),
    setRoom: (room: Partial<WorkLinkedSource>) => {
      state.watched = state.watched.map((entry) => ({ ...entry, room: { ...ROOM, ...room } }))
    }
  }
}

type Harness = ReturnType<typeof setup>

/** Poll, then poll again once the poll interval and the debounce passed so the batch goes out. */
async function pollAndFlush(t: Harness, waitMs = WATCH_POLL_MS): Promise<void> {
  await t.watcher.tick()
  t.advance(Math.max(waitMs, WATCH_DEBOUNCE_MS))
  await t.watcher.tick()
}

/** The next poll, past the room's interval. */
async function nextPass(t: Harness, ms = WATCH_POLL_MS): Promise<void> {
  t.advance(ms)
  await t.watcher.tick()
}

describe('WorkRoomWatcher (link receivers keep the room settings)', () => {
  it('uses settings changed between passes (room-config) without a restart', async () => {
    const t = setup()
    t.setMessages([msg(1, 'hi', { mine: true, sender: 'Lee' })])
    await t.watcher.tick()

    t.setRoom({ notifyKeywords: ['장애'] })
    t.setMessages([msg(2, 'lunch?'), msg(3, '장애 났어요')])
    await nextPass(t)
    await nextPass(t)
    expect(t.deliver).toHaveBeenCalledTimes(1)
    expect(t.deliver.mock.calls[0][0].subject).toBe('Messenger: 1 new in Ops')

    t.setRoom({ notify: 'all' })
    t.advance(WATCH_COOLDOWN_MS)
    t.setMessages([msg(4, 'lunch?')])
    await pollAndFlush(t)
    expect(t.deliver).toHaveBeenCalledTimes(2)
  })

  it('drops a batch gathered before the room was switched off', async () => {
    const t = setup({ room: { notify: 'all' } })
    t.setMessages([msg(1, 'old')])
    await t.watcher.tick()
    t.setMessages([msg(2, 'deploy at 3?')])
    await nextPass(t)

    t.setRoom({ notify: 'off' })
    await nextPass(t)
    t.setRoom({ notify: 'all' })
    await nextPass(t)

    expect(t.deliver).not.toHaveBeenCalled()
  })

  it('seeds each receiver on first sight, reports no history, and learns the user name', async () => {
    const t = setup({ room: { notify: 'all' } })
    t.setMessages([msg(1, 'old'), msg(2, 'older @me', { mine: true, sender: 'Lee' })])
    await pollAndFlush(t)
    expect(t.deliver).not.toHaveBeenCalled()
    expect(t.receivers.get('portal-connector:room:1#pm')).toMatchObject({
      lastId: '2',
      userName: 'Lee'
    })
    expect(t.rooms.get('portal-connector:room:1')).toMatchObject({ lastId: '2', userName: 'Lee' })
  })

  it('reports only new messages, batched into one orchestration message to the receiver', async () => {
    const t = setup({ room: { notify: 'all' } })
    t.setMessages([msg(1, 'old')])
    await t.watcher.tick()
    t.setMessages([msg(1, 'old'), msg(2, 'deploy at 3?'), msg(3, 'and the DB')])
    await nextPass(t)
    await nextPass(t)
    expect(t.deliver).toHaveBeenCalledTimes(1)
    const notice = t.deliver.mock.calls[0][0]
    expect(notice).toMatchObject({ from: 'room:group-1', to: 'term_pm' })
    expect(notice.subject).toBe('Messenger: 2 new in Ops')
    expect(notice.body).toContain('- Kim (09:02): deploy at 3?')
    expect(notice.body).toContain(
      'orca work room-read --room group-1 --since 2026-10-20 --group g1'
    )
    expect(t.receivers.get('portal-connector:room:1#pm')!.lastId).toBe('3')
  })

  it('filters to mentions of the user or a keyword by default, and every line in a 1:1 room', async () => {
    const t = setup({ room: { notifyKeywords: ['배포'] } })
    t.setMessages([msg(1, 'hi', { mine: true, sender: 'Lee' })])
    await t.watcher.tick()
    t.setMessages([msg(2, 'lunch?'), msg(3, 'Lee can you check'), msg(4, '오늘 배포 해요')])
    await nextPass(t)
    await nextPass(t)
    expect(t.deliver.mock.calls[0][0].subject).toBe('Messenger: 2 new in Ops')

    const direct = setup({ room: { kind: 'direct' } })
    await direct.watcher.tick()
    direct.setMessages([msg(5, 'lunch?')])
    await nextPass(direct)
    await nextPass(direct)
    expect(direct.deliver).toHaveBeenCalledTimes(1)
  })

  it('never reports the user’s own messages or echoes of what Orca sent', async () => {
    const t = setup({
      room: { notify: 'all' },
      echo: { ids: new Set(['3']), texts: new Set(['[AI 작성] 배포 완료']) }
    })
    await t.watcher.tick()
    t.setMessages([
      msg(2, 'mine', { mine: true }),
      msg(3, 'sent by the PM'),
      msg(4, '[AI 작성]  배포 완료')
    ])
    await pollAndFlush(t)
    expect(t.deliver).not.toHaveBeenCalled()
  })

  it('waits out the debounce, then keeps a per-receiver cooldown and a daily cap', async () => {
    const t = setup({ room: { notify: 'all' } })
    await t.watcher.tick()
    let id = 10
    const post = async (): Promise<void> => {
      id += 1
      t.setMessages([msg(id, `line ${id}`)])
      await nextPass(t)
    }
    await post()
    expect(t.deliver).not.toHaveBeenCalled()
    await nextPass(t)
    expect(t.deliver).toHaveBeenCalledTimes(1)
    await post()
    await nextPass(t)
    expect(t.deliver).toHaveBeenCalledTimes(1)
    t.advance(WATCH_COOLDOWN_MS)
    await t.watcher.tick()
    expect(t.deliver).toHaveBeenCalledTimes(2)
    for (let i = 0; i < WATCH_DAILY_CAP + 5; i++) {
      await post()
      t.advance(WATCH_COOLDOWN_MS)
      await t.watcher.tick()
    }
    // Same KST day (the loop spans < 24 h): capped.
    expect(t.deliver.mock.calls.length).toBeLessThanOrEqual(WATCH_DAILY_CAP)
  })
})

describe('WorkRoomWatcher (grants, 36)', () => {
  it('reads nothing for a room nobody hears about', async () => {
    const t = setup()
    t.state.watched = []
    await pollAndFlush(t)
    expect(t.recent).not.toHaveBeenCalled()
  })

  it('tells every receiver, reading the room once a pass', async () => {
    const t = setup({ room: { notify: 'all' }, receivers: [receiver('pm'), receiver('worker')] })
    await t.watcher.tick()
    t.setMessages([msg(2, 'deploy at 3?')])
    await nextPass(t)
    await nextPass(t)

    expect(t.recent).toHaveBeenCalledTimes(3)
    expect(t.deliver.mock.calls.map(([notice]) => notice.to).toSorted()).toEqual([
      'term_pm',
      'term_worker'
    ])
  })

  it('keeps each Work linking the same room on its own cursor and reads the room once', async () => {
    const t = setup({ room: { notify: 'all' } })
    const second = { groupId: 'g2', room: { ...ROOM, notify: 'all' as const } }
    t.state.watched = [
      { ...t.state.watched[0], receivers: [receiver('pm')] },
      { ...second, receivers: [receiver('other', { workId: 'g2' })] }
    ]
    await t.watcher.tick()
    t.setMessages([msg(2, 'deploy at 3?')])
    await nextPass(t)
    await nextPass(t)

    expect(t.recent).toHaveBeenCalledTimes(3)
    expect(t.deliver.mock.calls.map(([notice]) => notice.to).toSorted()).toEqual([
      'term_other',
      'term_pm'
    ])
    expect([...t.receivers.keys()].toSorted()).toEqual([
      'portal-connector:room:1#other',
      'portal-connector:room:1#pm'
    ])
    expect(t.deliver.mock.calls.find(([n]) => n.to === 'term_other')![0].body).toContain(
      '--group g2'
    )
  })

  it('gives a grant receiver every message posted since its grant, at once', async () => {
    const grantedAt = Date.parse('2026-10-20T09:05:00+09:00')
    const t = setup({
      receivers: [receiver('me', { origin: 'grant', level: 'send', createdAt: grantedAt })]
    })
    t.setMessages([msg(3, 'before the grant'), msg(7, 'lunch?')])
    await t.watcher.tick()
    t.advance(WATCH_GRANT_DEBOUNCE_MS)
    await t.watcher.tick()

    expect(t.deliver).toHaveBeenCalledTimes(1)
    expect(t.deliver.mock.calls[0][0].body).toContain('lunch?')
    expect(t.deliver.mock.calls[0][0].body).not.toContain('before the grant')
  })

  it('turns on notices and replies with one self-grant: the notice carries the job and the reply command', async () => {
    const grantedAt = Date.parse('2026-10-20T09:05:00+09:00')
    const t = setup({
      receivers: [
        receiver('me', {
          origin: 'grant',
          level: 'send',
          purpose: '배포 일정 협의',
          createdAt: grantedAt
        })
      ]
    })
    t.setMessages([msg(7, '몇 시에 하나요?')])
    await t.watcher.tick()
    await nextPass(t, WATCH_GRANT_DEBOUNCE_MS)

    const body = t.deliver.mock.calls[0][0].body as string
    expect(body).toContain('Your job in this room (from the user): 배포 일정 협의')
    expect(body).toContain(
      'Reply: orca work room-send --room group-1 --text-file <path> --group g1'
    )
  })

  it('uses the shorter grant debounce and cooldown', async () => {
    const t = setup({ receivers: [receiver('me', { origin: 'grant', level: 'send' })] })
    await t.watcher.tick()
    t.setMessages([msg(2, 'one')])
    await nextPass(t, WATCH_SEND_POLL_MS)
    await nextPass(t, WATCH_GRANT_DEBOUNCE_MS)
    expect(t.deliver).toHaveBeenCalledTimes(1)
    t.setMessages([msg(3, 'two')])
    await nextPass(t, WATCH_GRANT_COOLDOWN_MS)
    await nextPass(t, WATCH_GRANT_COOLDOWN_MS)
    expect(t.deliver).toHaveBeenCalledTimes(2)
  })

  it('drops what came while a receiver had no grant; its next grant starts fresh', async () => {
    const t = setup({ room: { notify: 'all' } })
    await t.watcher.tick()
    expect(t.receivers.has('portal-connector:room:1#pm')).toBe(true)

    t.state.watched = []
    await nextPass(t)
    expect(t.receivers.size).toBe(0)
    t.setMessages([msg(2, 'while nobody listened')])
    await nextPass(t)

    t.state.watched = [
      { groupId: 'g1', room: { ...ROOM, notify: 'all' }, receivers: [receiver('pm2')] }
    ]
    await pollAndFlush(t)
    expect(t.deliver).not.toHaveBeenCalled()
  })

  it('holds a hibernated receiver’s notice, asks for a wake, and delivers once it is live', async () => {
    const asleep: WatchedReceiver = {
      grant: grantOf('pm'),
      resolved: { state: 'sleeping', worktreeId: 'folder:f1' }
    }
    const t = setup({ room: { notify: 'all' }, receivers: [asleep] })
    await t.watcher.tick()
    t.setMessages([msg(2, 'deploy at 3?')])
    await nextPass(t)
    await nextPass(t)
    await nextPass(t, 10_000)

    expect(t.deliver).not.toHaveBeenCalled()
    expect(t.wake).toHaveBeenCalledTimes(1)
    expect(t.wake).toHaveBeenCalledWith('folder:f1')

    t.state.watched = [
      { ...t.state.watched[0], receivers: [{ ...asleep, resolved: live('term_woken') }] }
    ]
    await t.watcher.tick()
    expect(t.deliver).toHaveBeenCalledTimes(1)
    expect(t.deliver.mock.calls[0][0].to).toBe('term_woken')
  })

  it('reads a send-granted room every 30 s even in the background', async () => {
    const t = setup({ foreground: false, receivers: [receiver('me', { level: 'send' })] })
    await t.watcher.tick()
    await nextPass(t, WATCH_SEND_POLL_MS)
    expect(t.recent).toHaveBeenCalledTimes(2)

    const slow = setup({ foreground: false })
    await slow.watcher.tick()
    await nextPass(slow, WATCH_SEND_POLL_MS)
    expect(slow.recent).toHaveBeenCalledTimes(1)
    await nextPass(slow, WATCH_BACKGROUND_POLL_MS)
    expect(slow.recent).toHaveBeenCalledTimes(2)
  })
})

describe('WorkRoomWatcher (scheduling and failures)', () => {
  it('backs off exponentially on connector errors and longest on a login problem; busy is not an error', async () => {
    const t = setup()
    t.fail({ ok: false, reason: 'failed', message: 'boom' })
    await t.watcher.tick()
    await t.watcher.tick()
    expect(t.recent).toHaveBeenCalledTimes(1)
    t.advance(WATCH_POLL_MS * 2)
    await t.watcher.tick()
    expect(t.recent).toHaveBeenCalledTimes(2)
    t.advance(WATCH_POLL_MS * 2)
    await t.watcher.tick()
    expect(t.recent).toHaveBeenCalledTimes(2)
    t.advance(WATCH_POLL_MS * 2)
    await t.watcher.tick()
    expect(t.recent).toHaveBeenCalledTimes(3)

    const auth = setup()
    auth.fail({ ok: false, reason: 'auth-required', message: 'login' })
    await auth.watcher.tick()
    auth.advance(29 * 60_000)
    await auth.watcher.tick()
    expect(auth.recent).toHaveBeenCalledTimes(1)
    auth.advance(60_000)
    auth.fail(null)
    await auth.watcher.tick()
    expect(auth.recent).toHaveBeenCalledTimes(2)

    const busy = setup()
    busy.fail({ ok: false, reason: 'busy', message: 'loading' })
    await busy.watcher.tick()
    await nextPass(busy)
    expect(busy.recent).toHaveBeenCalledTimes(2)
  })

  it('never overlaps passes', async () => {
    const t = setup()
    let release: () => void = () => {}
    t.recent.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ ok: true, messages: [] })
        })
    )
    const first = t.watcher.tick()
    await t.watcher.tick()
    expect(t.recent).toHaveBeenCalledTimes(1)
    release()
    await first
  })

  it('reschedules slower in the background, every 30 s while a grant is active, and stops cleanly', async () => {
    const timers: { run: () => void; ms: number }[] = []
    let foreground = true
    let watched: WatchedRoom[] = []
    const watcher = new WorkRoomWatcher({
      listRooms: () => watched,
      recent: vi.fn(async () => ({ ok: true as const, messages: [] })),
      echo: () => ({ ids: new Set(), texts: new Set() }),
      deliver: vi.fn(),
      cursors: {
        getRoom: () => undefined,
        setRoom: () => {},
        getReceiver: () => undefined,
        setReceiver: () => {},
        retainReceivers: () => {}
      },
      isForeground: () => foreground,
      setTimer: (run, ms) => timers.push({ run, ms }),
      clearTimer: () => {}
    })
    watcher.start()
    expect(timers[0].ms).toBe(WATCH_POLL_MS)
    foreground = false
    timers[0].run()
    await vi.waitFor(() => expect(timers).toHaveLength(2))
    expect(timers[1].ms).toBe(WATCH_BACKGROUND_POLL_MS)
    watched = [{ groupId: 'g1', room: ROOM, receivers: [receiver('me', { level: 'send' })] }]
    timers[1].run()
    await vi.waitFor(() => expect(timers).toHaveLength(3))
    expect(timers[2].ms).toBe(WATCH_SEND_POLL_MS)
    watcher.stop()
    timers[2].run()
    await new Promise((r) => setTimeout(r, 0))
    expect(timers).toHaveLength(3)
  })
})
