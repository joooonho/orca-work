import { isConnectorRef } from './work-linked-sources'

/**
 * Which agents hear about a linked room (36). `read` gets real-time notices;
 * `send` also lets that agent's `room-send` go out without the user's review.
 */
export const WORK_ROOM_GRANT_LEVELS = ['read', 'send'] as const
export type WorkRoomGrantLevel = (typeof WORK_ROOM_GRANT_LEVELS)[number]

/** `link`: made by `room-link` for the terminal that ran it. `grant`: made by `room-grant`. */
export const WORK_ROOM_GRANT_ORIGINS = ['link', 'grant'] as const
export type WorkRoomGrantOrigin = (typeof WORK_ROOM_GRANT_ORIGINS)[number]

export const WORK_ROOM_GRANT_PURPOSE_MAX_CHARS = 500
/** Grants a Work keeps; the oldest go first past it. */
export const WORK_ROOM_GRANTS_KEPT_PER_WORK = 200

/**
 * The agent a grant reaches. The pane key is the identity (it survives a
 * hibernation wake); the agent session id re-finds the agent when a wake opens
 * a fresh pane; the handle is only the last one seen.
 */
export type WorkRoomGrantReceiver = {
  paneKey: string
  handle: string | null
  agentSessionId: string | null
  worktreeId: string | null
}

export type WorkRoomGrant = {
  id: string
  workId: string
  connectorId: string
  roomRef: string
  receiver: WorkRoomGrantReceiver
  level: WorkRoomGrantLevel
  origin: WorkRoomGrantOrigin
  /** What the user asked this agent to do in the room; repeated in every notice. */
  purpose: string | null
  createdAt: number
  /** `--until`; null means until the agent's task ends or its terminal closes. */
  expiresAt: number | null
}

export type WorkRoomGrantRoom = Pick<WorkRoomGrant, 'workId' | 'connectorId' | 'roomRef'>

export function isSameGrantRoom(a: WorkRoomGrantRoom, b: WorkRoomGrantRoom): boolean {
  return a.workId === b.workId && a.connectorId === b.connectorId && a.roomRef === b.roomRef
}

export function isGrantExpired(grant: Pick<WorkRoomGrant, 'expiresAt'>, now: number): boolean {
  return grant.expiresAt !== null && grant.expiresAt <= now
}

export function grantAllowsSend(grant: Pick<WorkRoomGrant, 'level'>): boolean {
  return grant.level === 'send'
}

/** Grants still in force for one room of one Work. */
export function activeGrantsForRoom(
  grants: readonly WorkRoomGrant[],
  room: WorkRoomGrantRoom,
  now: number
): WorkRoomGrant[] {
  return grants.filter((grant) => isSameGrantRoom(grant, room) && !isGrantExpired(grant, now))
}

export type WorkRoomGrantRequest = WorkRoomGrantRoom & {
  receiver: WorkRoomGrantReceiver
  level: WorkRoomGrantLevel
  origin: WorkRoomGrantOrigin
  purpose: string | null
  expiresAt: number | null
}

export type WorkRoomGrantUpsert = {
  grants: WorkRoomGrant[]
  grant: WorkRoomGrant
  /** Null when the agent had no grant on this room before. */
  previous: WorkRoomGrant | null
}

/**
 * One grant per room and pane. A link never lowers or replaces a grant the user
 * gave; an explicit grant replaces whatever was there, so `--level read` can step `send` down.
 */
export function upsertWorkRoomGrant(
  grants: readonly WorkRoomGrant[],
  request: WorkRoomGrantRequest,
  ids: { createId: () => string; now: number }
): WorkRoomGrantUpsert {
  const index = grants.findIndex(
    (grant) =>
      isSameGrantRoom(grant, request) &&
      grant.receiver.paneKey === request.receiver.paneKey &&
      !isGrantExpired(grant, ids.now)
  )
  const previous = index === -1 ? null : grants[index]
  if (previous && request.origin === 'link') {
    return { grants: [...grants], grant: previous, previous }
  }
  const grant: WorkRoomGrant = {
    id: previous?.id ?? ids.createId(),
    workId: request.workId,
    connectorId: request.connectorId,
    roomRef: request.roomRef,
    receiver: request.receiver,
    level: request.level,
    origin: request.origin,
    purpose: request.purpose ?? (request.origin === 'link' ? null : (previous?.purpose ?? null)),
    createdAt: previous?.createdAt ?? ids.now,
    expiresAt: request.expiresAt
  }
  const rest = grants.filter(
    (entry, i) =>
      i !== index &&
      // Why: an expired grant on the same pane would shadow nothing, but would linger in listings.
      !(
        isSameGrantRoom(entry, request) &&
        entry.receiver.paneKey === request.receiver.paneKey &&
        isGrantExpired(entry, ids.now)
      )
  )
  return { grants: pruneWorkRoomGrants([...rest, grant]), grant, previous }
}

/** Oldest first out once a Work holds more than it keeps. */
export function pruneWorkRoomGrants(grants: readonly WorkRoomGrant[]): WorkRoomGrant[] {
  const counts = new Map<string, number>()
  const kept: WorkRoomGrant[] = []
  for (const grant of grants.toSorted((a, b) => b.createdAt - a.createdAt)) {
    const count = counts.get(grant.workId) ?? 0
    if (count < WORK_ROOM_GRANTS_KEPT_PER_WORK) {
      counts.set(grant.workId, count + 1)
      kept.push(grant)
    }
  }
  const keptIds = new Set(kept.map((grant) => grant.id))
  return grants.filter((grant) => keptIds.has(grant.id))
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function nonBlank(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function finiteOrNull(value: unknown): number | null | undefined {
  if (value === null || value === undefined) {
    return null
  }
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function normalizeReceiver(value: unknown): WorkRoomGrantReceiver | undefined {
  const raw = asRecord(value)
  const paneKey = nonBlank(raw?.paneKey)
  if (!raw || !paneKey) {
    return undefined
  }
  return {
    paneKey,
    handle: stringOrNull(raw.handle),
    agentSessionId: stringOrNull(raw.agentSessionId),
    worktreeId: stringOrNull(raw.worktreeId)
  }
}

export function normalizeWorkRoomGrant(value: unknown): WorkRoomGrant | undefined {
  const raw = asRecord(value)
  if (!raw) {
    return undefined
  }
  const id = nonBlank(raw.id)
  const workId = nonBlank(raw.workId)
  const connectorId = nonBlank(raw.connectorId)
  const receiver = normalizeReceiver(raw.receiver)
  const level = WORK_ROOM_GRANT_LEVELS.find((entry) => entry === raw.level)
  const origin = WORK_ROOM_GRANT_ORIGINS.find((entry) => entry === raw.origin)
  const expiresAt = finiteOrNull(raw.expiresAt)
  if (
    !id ||
    !workId ||
    !connectorId ||
    !isConnectorRef(raw.roomRef) ||
    !receiver ||
    !level ||
    !origin ||
    typeof raw.createdAt !== 'number' ||
    !Number.isFinite(raw.createdAt) ||
    expiresAt === undefined
  ) {
    return undefined
  }
  const purpose = stringOrNull(raw.purpose)
  return {
    id,
    workId,
    connectorId,
    roomRef: raw.roomRef,
    receiver,
    level,
    origin,
    purpose: purpose ? purpose.slice(0, WORK_ROOM_GRANT_PURPOSE_MAX_CHARS) : null,
    createdAt: raw.createdAt,
    expiresAt
  }
}

/** Load-time cleanup: malformed rows, rows of deleted Works, and expired grants go. */
export function normalizeWorkRoomGrants(
  value: unknown,
  liveWorkIds: ReadonlySet<string>,
  now: number
): WorkRoomGrant[] {
  if (!Array.isArray(value)) {
    return []
  }
  const seen = new Set<string>()
  const grants: WorkRoomGrant[] = []
  for (const entry of value) {
    const grant = normalizeWorkRoomGrant(entry)
    if (
      !grant ||
      seen.has(grant.id) ||
      !liveWorkIds.has(grant.workId) ||
      isGrantExpired(grant, now)
    ) {
      continue
    }
    seen.add(grant.id)
    grants.push(grant)
  }
  return pruneWorkRoomGrants(grants)
}

/** Unlinking a room ends every grant on it; a later link starts over. */
export function retainGrantsOfLinkedRooms(
  grants: readonly WorkRoomGrant[],
  workId: string,
  linked: readonly { connectorId: string; ref: string }[]
): WorkRoomGrant[] {
  return grants.filter(
    (grant) =>
      grant.workId !== workId ||
      linked.some((room) => room.connectorId === grant.connectorId && room.ref === grant.roomRef)
  )
}
