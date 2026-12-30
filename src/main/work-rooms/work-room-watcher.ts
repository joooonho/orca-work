import { workRoomNotifyMode, type WorkLinkedSource } from '../../shared/work-linked-sources'
import type { WorkRoomGrant } from '../../shared/work-room-grants'
import {
  FIRST_WORK_ROOM_MESSAGE_ID,
  compareWorkRoomMessageIds
} from '../../shared/work-room-message-id'
import type { WorkRoomMessage } from '../../shared/work-room-types'
import type { ResolvedGrantReceiver } from './work-room-grant-receivers'
import { formatRoomNotice, selectNotable, type RoomEcho } from './work-room-notice'
import type { WorkRoomRecent } from './work-room-service'
import {
  advanceCursor,
  isPastCursor,
  receiverCursorKey,
  type RoomCursor
} from './work-room-watch-cursors'
import {
  WATCH_POLL_MS,
  WATCH_SEND_POLL_MS,
  WATCH_WAKE_RETRY_MS,
  isAfterGrant,
  receiverFilter,
  receiverTiming,
  roomPollInterval
} from './work-room-watch-policy'

export {
  WATCH_BACKGROUND_POLL_MS,
  WATCH_COOLDOWN_MS,
  WATCH_DAILY_CAP,
  WATCH_DEBOUNCE_MS,
  WATCH_GRANT_COOLDOWN_MS,
  WATCH_GRANT_DAILY_CAP,
  WATCH_GRANT_DEBOUNCE_MS,
  WATCH_POLL_MS,
  WATCH_SEND_POLL_MS
} from './work-room-watch-policy'

const BACKOFF_MAX_MS = 30 * 60_000
const READ_LIMIT = 200
const KST_OFFSET_MS = 9 * 3_600_000

/** One agent a linked room's notices go to, and where that agent is right now. */
export type WatchedReceiver = { grant: WorkRoomGrant; resolved: ResolvedGrantReceiver }

/** A linked room of one Work with the agents granted on it; rooms nobody is granted are left out. */
export type WatchedRoom = { groupId: string; room: WorkLinkedSource; receivers: WatchedReceiver[] }

export type WorkRoomWatcherDeps = {
  listRooms: () => WatchedRoom[]
  recent: (fetchKey: string, since: string, limit: number) => Promise<WorkRoomRecent>
  echo: (groupId: string, ref: string) => RoomEcho
  /** Insert one orchestration message and push it through the idle-delivery path. */
  deliver: (notice: { from: string; to: string; subject: string; body: string }) => void
  /** Ask the desktop to wake the hibernated agents of a worktree; notices wait until one is live. */
  wake?: (worktreeId: string) => void
  cursors: {
    getRoom: (roomKey: string) => RoomCursor | undefined
    setRoom: (roomKey: string, c: RoomCursor) => void
    getReceiver: (key: string) => RoomCursor | undefined
    setReceiver: (key: string, c: RoomCursor) => void
    retainReceivers: (keep: ReadonlySet<string>) => void
  }
  isForeground: () => boolean
  now?: () => number
  setTimer?: (run: () => void, ms: number) => unknown
  clearTimer?: (timer: unknown) => void
  log?: (message: string) => void
}

type RoomState = { failures: number; retryAt: number; polledAt: number }

type ReceiverState = {
  pending: WorkRoomMessage[]
  pendingSince: number
  lastNoticeAt: number
  day: string
  sentToday: number
  wokeAt: number
}

export function kstDay(ms: number): string {
  return new Date(ms + KST_OFFSET_MS).toISOString().slice(0, 10)
}

function roomKey(room: WorkLinkedSource): string {
  return `${room.connectorId}:${room.fetchKey}`
}

/**
 * Watches the linked rooms someone is granted on (36) and tells each receiver
 * about new messages, batched into one orchestration message per receiver so the
 * idle injection delivers it. A room is read once a pass however many Works and
 * receivers share it; each receiver keeps its own cursor.
 */
export class WorkRoomWatcher {
  private readonly now: () => number
  private readonly rooms = new Map<string, RoomState>()
  private readonly receivers = new Map<string, ReceiverState>()
  private timer: unknown = null
  private running = false
  private stopped = true
  private fastPoll = false

  constructor(private readonly deps: WorkRoomWatcherDeps) {
    this.now = deps.now ?? Date.now
  }

  start(): void {
    this.stopped = false
    this.schedule(WATCH_POLL_MS)
  }

  stop(): void {
    this.stopped = true
    if (this.timer !== null) {
      ;(this.deps.clearTimer ?? ((t) => clearTimeout(t as NodeJS.Timeout)))(this.timer)
      this.timer = null
    }
  }

  private schedule(ms: number): void {
    if (this.stopped) {
      return
    }
    const set =
      this.deps.setTimer ??
      ((run: () => void, delay: number) => {
        const t = setTimeout(run, delay)
        t.unref?.()
        return t
      })
    this.timer = set(() => {
      this.timer = null
      void this.tick().finally(() => this.schedule(this.nextDelay()))
    }, ms)
  }

  private nextDelay(): number {
    // Why: a send-granted room or a grant batch must not wait out the 90 s / 5 min pass.
    return this.fastPoll ? WATCH_SEND_POLL_MS : roomPollInterval([], this.deps.isForeground())
  }

  /** One pass over every watched room; a pass still running makes this a no-op. */
  async tick(): Promise<void> {
    if (this.running) {
      return
    }
    this.running = true
    try {
      const watched = this.deps.listRooms()
      this.forgetGone(watched)
      const byRoom = new Map<string, WatchedRoom[]>()
      for (const entry of watched) {
        byRoom.set(roomKey(entry.room), [...(byRoom.get(roomKey(entry.room)) ?? []), entry])
      }
      this.fastPoll = watched.some((entry) =>
        entry.receivers.some(({ grant }) => grant.level === 'send' || grant.origin === 'grant')
      )
      for (const [key, entries] of byRoom) {
        await this.pollRoom(key, entries)
        for (const entry of entries) {
          for (const receiver of entry.receivers) {
            this.flush(entry, receiver)
          }
        }
      }
    } catch (error) {
      this.deps.log?.(
        `watch pass failed: ${error instanceof Error ? error.message : String(error)}`
      )
    } finally {
      this.running = false
    }
  }

  /** Receivers whose grant ended lose their batch and cursor; a later grant starts fresh. */
  private forgetGone(watched: readonly WatchedRoom[]): void {
    const keep = new Set(
      watched.flatMap((entry) =>
        entry.receivers.map(({ grant }) => receiverCursorKey(roomKey(entry.room), grant.id))
      )
    )
    for (const key of this.receivers.keys()) {
      if (!keep.has(key)) {
        this.receivers.delete(key)
      }
    }
    this.deps.cursors.retainReceivers(keep)
  }

  private roomState(key: string): RoomState {
    let state = this.rooms.get(key)
    if (!state) {
      state = { failures: 0, retryAt: 0, polledAt: Number.NEGATIVE_INFINITY }
      this.rooms.set(key, state)
    }
    return state
  }

  private receiverState(key: string): ReceiverState {
    let state = this.receivers.get(key)
    if (!state) {
      state = { pending: [], pendingSince: 0, lastNoticeAt: 0, day: '', sentToday: 0, wokeAt: 0 }
      this.receivers.set(key, state)
    }
    return state
  }

  private async pollRoom(key: string, entries: readonly WatchedRoom[]): Promise<void> {
    const state = this.roomState(key)
    const now = this.now()
    const grants = entries.flatMap((entry) => entry.receivers.map(({ grant }) => grant))
    if (
      now < state.retryAt ||
      now - state.polledAt < roomPollInterval(grants, this.deps.isForeground())
    ) {
      return
    }
    const roomCursor = this.deps.cursors.getRoom(key)
    const since = this.readFrom(key, grants, now)
    const result = await this.deps.recent(entries[0].room.fetchKey, since, READ_LIMIT)
    state.polledAt = now
    if (!result.ok) {
      this.backOff(state, result, entries[0].room.ref)
      return
    }
    state.failures = 0
    state.retryAt = 0
    const messages = result.messages
    const newest = messages.reduce<WorkRoomMessage | null>(
      (top, m) => (!top || compareWorkRoomMessageIds(m.id, top.id) > 0 ? m : top),
      null
    )
    const userName = messages.findLast((m) => m.mine)?.sender ?? roomCursor?.userName
    for (const entry of entries) {
      const echo = this.deps.echo(entry.groupId, entry.room.ref)
      for (const { grant } of entry.receivers) {
        const cursorKey = receiverCursorKey(key, grant.id)
        const cursor = this.deps.cursors.getReceiver(cursorKey)
        const filter = receiverFilter(grant, entry.room, userName)
        const fresh = cursor
          ? messages
          : // Why: a new receiver hears only what came after its grant; history is never reported.
            messages.filter((message) => isAfterGrant(message.at, grant.createdAt))
        const notable = selectNotable(
          fresh,
          cursor?.lastId ?? FIRST_WORK_ROOM_MESSAGE_ID,
          filter,
          echo
        )
        if (!cursor || isPastCursor(newest, cursor)) {
          this.deps.cursors.setReceiver(cursorKey, advanceCursor(cursor, newest, userName))
        }
        if (notable.length > 0) {
          const receiver = this.receiverState(cursorKey)
          if (receiver.pending.length === 0) {
            receiver.pendingSince = now
          }
          receiver.pending = [...receiver.pending, ...notable].slice(-READ_LIMIT)
        }
      }
    }
    this.deps.cursors.setRoom(key, advanceCursor(roomCursor, newest, userName))
  }

  /** The earliest KST day any receiver still needs, so one read serves them all. */
  private readFrom(key: string, grants: readonly WorkRoomGrant[], now: number): string {
    const days = grants.map((grant) => {
      const cursor = this.deps.cursors.getReceiver(receiverCursorKey(key, grant.id))
      return cursor?.lastAt ? cursor.lastAt.slice(0, 10) : kstDay(cursor ? now : grant.createdAt)
    })
    return days.reduce((earliest, day) => (day < earliest ? day : earliest), kstDay(now))
  }

  private backOff(state: RoomState, result: Extract<WorkRoomRecent, { ok: false }>, ref: string) {
    if (result.reason === 'busy') {
      return
    }
    state.failures += 1
    // Why: a login problem will not fix itself in 90 s; wait the longest before asking the portal again.
    const delay =
      result.reason === 'failed'
        ? Math.min(WATCH_POLL_MS * 2 ** state.failures, BACKOFF_MAX_MS)
        : BACKOFF_MAX_MS
    state.retryAt = this.now() + delay
    this.deps.log?.(`room ${ref}: ${result.reason} (${result.message}); retry in ${delay / 1000}s`)
  }

  private flush({ groupId, room }: WatchedRoom, { grant, resolved }: WatchedReceiver): void {
    const state = this.receiverState(receiverCursorKey(roomKey(room), grant.id))
    if (grant.origin === 'link' && workRoomNotifyMode(room) === 'off') {
      // A batch gathered before the room was switched off must not go out once it is switched back on.
      state.pending = []
      return
    }
    const now = this.now()
    const timing = receiverTiming(grant)
    if (state.pending.length === 0 || now - state.pendingSince < timing.debounceMs) {
      return
    }
    if (now - state.lastNoticeAt < timing.cooldownMs) {
      return
    }
    if (resolved.state !== 'live') {
      // Why (36 decision 7): a hibernated agent is not gone; its notice waits for the wake.
      if (resolved.state === 'sleeping' && now - state.wokeAt >= WATCH_WAKE_RETRY_MS) {
        state.wokeAt = now
        this.deps.wake?.(resolved.worktreeId)
      }
      return
    }
    const day = kstDay(now)
    if (state.day !== day) {
      state.day = day
      state.sentToday = 0
    }
    if (state.sentToday >= timing.dailyCap) {
      // Why: past the cap the batch is dropped, not hoarded, so tomorrow does not open with a flood.
      state.pending = []
      return
    }
    const messages = state.pending.toSorted((a, b) => compareWorkRoomMessageIds(a.id, b.id))
    const since = messages[0].at?.slice(0, 10) ?? day
    const notice = formatRoomNotice({ groupId, room, messages, since, grant })
    try {
      this.deps.deliver({ from: `room:${room.ref}`, to: resolved.terminal.handle, ...notice })
    } catch (error) {
      this.deps.log?.(`notice for ${room.ref} failed: ${String(error)}`)
      return
    }
    state.pending = []
    state.lastNoticeAt = now
    state.sentToday += 1
  }
}
