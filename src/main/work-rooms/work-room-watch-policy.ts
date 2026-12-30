import {
  normalizeNotifyKeywords,
  workRoomNotifyMode,
  type WorkLinkedSource
} from '../../shared/work-linked-sources'
import type { WorkRoomGrant } from '../../shared/work-room-grants'
import type { NoticeFilter } from './work-room-notice'

/** Poll cadence while an Orca window is in front; much slower when it is hidden. */
export const WATCH_POLL_MS = 90_000
export const WATCH_BACKGROUND_POLL_MS = 5 * 60_000
/** A room an agent may answer in (a `send` grant) polls this often even behind other windows. */
export const WATCH_SEND_POLL_MS = 30_000
/** A `link` batch waits this long for more messages before it goes out. */
export const WATCH_DEBOUNCE_MS = 60_000
/** At most one `link` notice per room and receiver this often. */
export const WATCH_COOLDOWN_MS = 5 * 60_000
/** `link` notices per room and receiver per KST day; beyond it the room stays quiet until tomorrow. */
export const WATCH_DAILY_CAP = 20
/** A `grant` receiver follows a conversation, so its batches go out far sooner. */
export const WATCH_GRANT_DEBOUNCE_MS = 10_000
export const WATCH_GRANT_COOLDOWN_MS = 30_000
export const WATCH_GRANT_DAILY_CAP = 200
/** A hibernated receiver is asked to wake at most this often while its notice waits. */
export const WATCH_WAKE_RETRY_MS = 2 * 60_000

export type ReceiverTiming = { debounceMs: number; cooldownMs: number; dailyCap: number }

const LINK_TIMING: ReceiverTiming = {
  debounceMs: WATCH_DEBOUNCE_MS,
  cooldownMs: WATCH_COOLDOWN_MS,
  dailyCap: WATCH_DAILY_CAP
}
const GRANT_TIMING: ReceiverTiming = {
  debounceMs: WATCH_GRANT_DEBOUNCE_MS,
  cooldownMs: WATCH_GRANT_COOLDOWN_MS,
  dailyCap: WATCH_GRANT_DAILY_CAP
}

export function receiverTiming(grant: Pick<WorkRoomGrant, 'origin'>): ReceiverTiming {
  return grant.origin === 'grant' ? GRANT_TIMING : LINK_TIMING
}

/**
 * Which messages a receiver hears about. A `link` grant keeps the room's own
 * notice settings (`room-config`); a `grant` was given for this room, so every message counts.
 */
export function receiverFilter(
  grant: Pick<WorkRoomGrant, 'origin'>,
  room: Pick<WorkLinkedSource, 'notify' | 'notifyKeywords' | 'kind'>,
  userName: string | undefined
): NoticeFilter {
  return {
    mode: grant.origin === 'grant' ? 'all' : workRoomNotifyMode(room),
    mentionWords: [
      ...(userName ? [userName] : []),
      ...normalizeNotifyKeywords(room.notifyKeywords)
    ],
    direct: room.kind === 'direct'
  }
}

/** How often a room is read: fast while anyone may answer in it, else by window focus. */
export function roomPollInterval(
  grants: readonly Pick<WorkRoomGrant, 'level'>[],
  foreground: boolean
): number {
  if (grants.some((grant) => grant.level === 'send')) {
    return WATCH_SEND_POLL_MS
  }
  return foreground ? WATCH_POLL_MS : WATCH_BACKGROUND_POLL_MS
}

/** When a first-seen receiver starts: messages from the minute its grant was made are new to it. */
export function isAfterGrant(at: string | null, grantCreatedAt: number): boolean {
  if (!at) {
    return false
  }
  const ms = Date.parse(at)
  // Why: room times carry minutes only at best, so the grant's own minute counts as after it.
  return Number.isFinite(ms) && ms >= grantCreatedAt - (grantCreatedAt % 60_000)
}
