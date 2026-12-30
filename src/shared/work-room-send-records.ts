import {
  WORK_ROOM_SEND_FINISHED_STATES,
  WORK_ROOM_SEND_MODES,
  WORK_ROOM_SEND_REVIEW_REASONS,
  WORK_ROOM_SEND_STATES,
  WORK_ROOM_SEND_TRANSITIONS,
  WORK_ROOM_SENDS_KEPT_PER_WORK,
  type WorkRoomSendChanges,
  type WorkRoomSendError,
  type WorkRoomSendPortal,
  type WorkRoomSendRecord,
  type WorkRoomSendSender,
  type WorkRoomSendState
} from './work-room-send-types'
import { toWorkRoomMessageId, type WorkRoomMessageId } from './work-room-message-id'
import { WORK_LINKED_SOURCE_KINDS, isConnectorRef } from './work-linked-sources'

type Raw = Record<string, unknown>

function asRecord(value: unknown): Raw | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : undefined
}

function oneOf<T extends string>(values: readonly T[], value: unknown): T | undefined {
  return values.find((entry) => entry === value)
}

function finiteOrNull(value: unknown): number | null | undefined {
  if (value === null || value === undefined) {
    return null
  }
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/** Records saved before portal 4.0 keep the id as a number. */
function messageIdOrNull(value: unknown): WorkRoomMessageId | null | undefined {
  return value === null || value === undefined ? null : (toWorkRoomMessageId(value) ?? undefined)
}

function stringOrNull(value: unknown): string | null | undefined {
  if (value === null || value === undefined) {
    return null
  }
  return typeof value === 'string' ? value : undefined
}

function normalizePortal(value: unknown): WorkRoomSendPortal | null | undefined {
  if (value === null || value === undefined) {
    return null
  }
  const raw = asRecord(value)
  const code = stringOrNull(raw?.code)
  const messageId = messageIdOrNull(raw?.messageId)
  if (!raw || typeof raw.status !== 'number' || code === undefined || messageId === undefined) {
    return undefined
  }
  return {
    status: raw.status,
    code,
    messageId,
    body: raw.body ?? null,
    bodyTruncated: raw.bodyTruncated === true
  }
}

function normalizeError(value: unknown): WorkRoomSendError | null | undefined {
  if (value === null || value === undefined) {
    return null
  }
  const raw = asRecord(value)
  const delivered = oneOf(['no', 'unknown'] as const, raw?.delivered)
  if (!raw || typeof raw.kind !== 'string' || typeof raw.message !== 'string' || !delivered) {
    return undefined
  }
  return {
    kind: raw.kind,
    message: raw.message,
    delivered,
    ...(typeof raw.limit === 'number' && Number.isFinite(raw.limit) ? { limit: raw.limit } : {})
  }
}

/** A malformed sender only loses the field; the send itself stays on record. */
function normalizeSender(value: unknown): WorkRoomSendSender | undefined {
  const raw = asRecord(value)
  if (!raw || typeof raw.paneKey !== 'string' || raw.paneKey.length === 0) {
    return undefined
  }
  const handle = stringOrNull(raw.handle)
  const grantId = stringOrNull(raw.grantId)
  return {
    paneKey: raw.paneKey,
    handle: handle ?? null,
    grantId: grantId ?? null
  }
}

/** Rebuilt field by field so unknown keys never reach disk; undefined for anything malformed. */
export function normalizeWorkRoomSendRecord(value: unknown): WorkRoomSendRecord | undefined {
  const raw = asRecord(value)
  const room = asRecord(raw?.room)
  const kind = oneOf(WORK_LINKED_SOURCE_KINDS, room?.kind)
  const mode = oneOf(WORK_ROOM_SEND_MODES, raw?.mode)
  const state = oneOf(WORK_ROOM_SEND_STATES, raw?.state)
  const reviewReason =
    raw?.reviewReason === null ? null : oneOf(WORK_ROOM_SEND_REVIEW_REASONS, raw?.reviewReason)
  const editedText = stringOrNull(raw?.editedText)
  const sentText = stringOrNull(raw?.sentText)
  const decidedAt = finiteOrNull(raw?.decidedAt)
  const attemptedAt = finiteOrNull(raw?.attemptedAt)
  const sentAt = finiteOrNull(raw?.sentAt)
  const portal = normalizePortal(raw?.portal)
  const error = normalizeError(raw?.error)
  const sentBy = normalizeSender(raw?.sentBy)
  if (
    !raw ||
    !room ||
    typeof raw.id !== 'string' ||
    raw.id.length === 0 ||
    typeof raw.workId !== 'string' ||
    raw.workId.length === 0 ||
    !isConnectorRef(room.ref) ||
    typeof room.label !== 'string' ||
    !kind ||
    !mode ||
    !state ||
    reviewReason === undefined ||
    typeof raw.text !== 'string' ||
    editedText === undefined ||
    sentText === undefined ||
    typeof raw.cmid !== 'number' ||
    !Number.isSafeInteger(raw.cmid) ||
    typeof raw.createdAt !== 'number' ||
    !Number.isFinite(raw.createdAt) ||
    decidedAt === undefined ||
    attemptedAt === undefined ||
    sentAt === undefined ||
    portal === undefined ||
    error === undefined
  ) {
    return undefined
  }
  return {
    id: raw.id,
    workId: raw.workId,
    room: { ref: room.ref, label: room.label, kind },
    mode,
    reviewReason,
    state,
    text: raw.text,
    editedText,
    sentText,
    cmid: raw.cmid,
    createdAt: raw.createdAt,
    decidedAt,
    attemptedAt,
    sentAt,
    portal,
    error,
    ...(sentBy ? { sentBy } : {})
  }
}

/** A send the app quit in the middle of: never resent, and `unknown` once it reached the connector. */
function settleInterrupted(record: WorkRoomSendRecord): WorkRoomSendRecord {
  if (record.state !== 'sending') {
    return record
  }
  const reached = record.attemptedAt !== null
  return {
    ...record,
    state: reached ? 'unknown' : 'failed',
    error: {
      kind: 'interrupted',
      message: reached
        ? 'Orca quit while the send was running; whether it went out is unknown.'
        : 'Orca quit before the send started; nothing went out.',
      delivered: reached ? 'unknown' : 'no'
    }
  }
}

export function isFinishedWorkRoomSend(state: WorkRoomSendState): boolean {
  return WORK_ROOM_SEND_FINISHED_STATES.includes(state)
}

/** Keeps every unfinished record and each Work's newest WORK_ROOM_SENDS_KEPT_PER_WORK finished ones. */
export function pruneWorkRoomSends(records: readonly WorkRoomSendRecord[]): WorkRoomSendRecord[] {
  const keep = new Set<WorkRoomSendRecord>()
  const finishedByWork = new Map<string, WorkRoomSendRecord[]>()
  for (const record of records) {
    if (!isFinishedWorkRoomSend(record.state)) {
      keep.add(record)
      continue
    }
    finishedByWork.set(record.workId, [...(finishedByWork.get(record.workId) ?? []), record])
  }
  for (const finished of finishedByWork.values()) {
    const newest = finished
      .map((record, index) => ({ record, index }))
      .sort((a, b) => b.record.createdAt - a.record.createdAt || b.index - a.index)
      .slice(0, WORK_ROOM_SENDS_KEPT_PER_WORK)
    for (const { record } of newest) {
      keep.add(record)
    }
  }
  return records.filter((record) => keep.has(record))
}

/**
 * The persisted send log at load: malformed or duplicate records and records
 * of Works that no longer exist are dropped, and a send cut off by a quit settles.
 */
export function normalizeWorkRoomSends(
  value: unknown,
  workIds: ReadonlySet<string>
): WorkRoomSendRecord[] {
  if (!Array.isArray(value)) {
    return []
  }
  const seen = new Set<string>()
  const records: WorkRoomSendRecord[] = []
  for (const entry of value) {
    const record = normalizeWorkRoomSendRecord(entry)
    if (!record || seen.has(record.id) || !workIds.has(record.workId)) {
      continue
    }
    seen.add(record.id)
    records.push(settleInterrupted(record))
  }
  return pruneWorkRoomSends(records)
}

/** Normalized like a load; a record the normalizer would drop is a bug, so it throws. */
export function appendWorkRoomSendRecord(
  records: readonly WorkRoomSendRecord[],
  record: WorkRoomSendRecord
): WorkRoomSendRecord[] {
  const normalized = normalizeWorkRoomSendRecord(record)
  if (!normalized) {
    throw new Error('work_room_send_invalid')
  }
  return pruneWorkRoomSends([...records, normalized])
}

export type WorkRoomSendUpdate = {
  records: WorkRoomSendRecord[]
  record: WorkRoomSendRecord
  previousState: WorkRoomSendState
}

/**
 * Compare-and-set: applies `changes` only while the record is still in `expected`,
 * and only along WORK_ROOM_SEND_TRANSITIONS, so no record ever moves backwards.
 */
export function updateWorkRoomSendRecord(
  records: readonly WorkRoomSendRecord[],
  id: string,
  expected: WorkRoomSendState,
  changes: WorkRoomSendChanges
): WorkRoomSendUpdate | null {
  const index = records.findIndex((entry) => entry.id === id)
  const current = records[index]
  const next = changes.state ?? expected
  if (
    !current ||
    current.state !== expected ||
    (next !== expected && !WORK_ROOM_SEND_TRANSITIONS[expected].includes(next))
  ) {
    return null
  }
  // Why: written the way a load reads it, so a stray key never reaches disk.
  const record = normalizeWorkRoomSendRecord({ ...current, ...changes })
  if (!record) {
    return null
  }
  return {
    records: pruneWorkRoomSends(records.with(index, record)),
    record,
    previousState: current.state
  }
}
