/**
 * A messenger message id as plain decimal digits. Portal 4.0 ids have 19 digits,
 * past what a JavaScript number holds exactly, so ids are never kept as numbers.
 */
export type WorkRoomMessageId = string

/** Older than every real message: the starting point of a cursor. */
export const FIRST_WORK_ROOM_MESSAGE_ID: WorkRoomMessageId = '0'

/**
 * Takes the number an older connector, caller, or stored file used, or a decimal
 * string. Null for anything else, including a number already rounded past 2^53-1.
 */
export function toWorkRoomMessageId(value: unknown): WorkRoomMessageId | null {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= 0 ? String(value) : null
  }
  // Why strip zeros: equality and length both decide order, so one id must have one spelling.
  return typeof value === 'string' && /^\d+$/.test(value) ? value.replace(/^0+(?=\d)/, '') : null
}

/** Negative when `a` is older. Plain string order would put `998` after a 19-digit id. */
export function compareWorkRoomMessageIds(a: WorkRoomMessageId, b: WorkRoomMessageId): number {
  if (a.length !== b.length) {
    return a.length - b.length
  }
  return a === b ? 0 : a < b ? -1 : 1
}
