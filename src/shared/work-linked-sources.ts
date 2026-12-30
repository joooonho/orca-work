import type { IntakeSourceKind } from './intake-types'

/** Conversations a user linked to a Work; the Work's agents may read these and nothing else. */
export const WORK_LINKED_SOURCE_KINDS = ['direct', 'group', 'notice'] as const
export type WorkLinkedSourceKind = (typeof WORK_LINKED_SOURCE_KINDS)[number]

/** Which new room messages the agents that linked the room (`link` grants) hear about in real time. */
export const WORK_ROOM_NOTIFY_MODES = ['off', 'mentions', 'all'] as const
export type WorkRoomNotifyMode = (typeof WORK_ROOM_NOTIFY_MODES)[number]
/** Mentions only by default: a busy group room should not page the linking agent for every line. */
export const DEFAULT_WORK_ROOM_NOTIFY_MODE: WorkRoomNotifyMode = 'mentions'
export const WORK_ROOM_NOTIFY_KEYWORDS_MAX = 10
const NOTIFY_KEYWORD_MAX_LENGTH = 40

/** Field names follow `IntakeOrigin` (connectorId, source, roomRef → ref, roomKind → kind). */
export type WorkLinkedSource = {
  /** e.g. 'portal-connector'. */
  connectorId: string
  source: IntakeSourceKind
  kind: WorkLinkedSourceKind
  /** The connector's opaque room reference, e.g. `direct-2291`. */
  ref: string
  /** Room name at link time; display only. */
  label: string
  /** The connector's key for reading the room without listing rooms (e.g. `buddy:1234`); Orca never parses it. */
  fetchKey: string
  /** Lets every agent of the Work send without the user's review; set on the screen or by `orca work room-config`. */
  allowDirectSend: boolean
  linkedAt: number
  /** Real-time notices to the agents that linked the room; absent means DEFAULT_WORK_ROOM_NOTIFY_MODE. */
  notify?: WorkRoomNotifyMode
  /** Extra words that count as a mention (besides the user's own name). */
  notifyKeywords?: string[]
}

export function workRoomNotifyMode(source: Pick<WorkLinkedSource, 'notify'>): WorkRoomNotifyMode {
  return source.notify ?? DEFAULT_WORK_ROOM_NOTIFY_MODE
}

/** Trimmed, deduped, non-empty, capped; accepts a comma-separated string too. */
export function normalizeNotifyKeywords(value: unknown): string[] {
  const raw = typeof value === 'string' ? value.split(',') : Array.isArray(value) ? value : []
  const words: string[] = []
  for (const entry of raw) {
    const word = typeof entry === 'string' ? entry.trim().slice(0, NOTIFY_KEYWORD_MAX_LENGTH) : ''
    if (word && !words.includes(word)) {
      words.push(word)
    }
  }
  return words.slice(0, WORK_ROOM_NOTIFY_KEYWORDS_MAX)
}

export const WORK_LINKED_SOURCES_MAX = 30

// Why: a connector ref goes to argv as one argument; a dash-led or huge value is not a room.
export const CONNECTOR_REF_MAX_LENGTH = 256
export const CONNECTOR_REF_PATTERN = /^[^-\s][^\s]*$/

export function isConnectorRef(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= CONNECTOR_REF_MAX_LENGTH &&
    CONNECTOR_REF_PATTERN.test(value)
  )
}

function nonBlank(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

export function normalizeWorkLinkedSource(value: unknown): WorkLinkedSource | undefined {
  if (!value || typeof value !== 'object') {
    return undefined
  }
  const raw = value as Partial<Record<keyof WorkLinkedSource, unknown>>
  const connectorId = nonBlank(raw.connectorId)
  const source = nonBlank(raw.source)
  const kind = WORK_LINKED_SOURCE_KINDS.find((entry) => entry === raw.kind)
  if (
    !connectorId ||
    !source ||
    !kind ||
    !isConnectorRef(raw.ref) ||
    !isConnectorRef(raw.fetchKey) ||
    typeof raw.label !== 'string' ||
    typeof raw.linkedAt !== 'number' ||
    !Number.isFinite(raw.linkedAt)
  ) {
    return undefined
  }
  return {
    connectorId,
    source,
    kind,
    ref: raw.ref,
    label: raw.label.trim(),
    fetchKey: raw.fetchKey,
    allowDirectSend: raw.allowDirectSend === true,
    linkedAt: raw.linkedAt,
    ...notifyFields(raw.notify, raw.notifyKeywords)
  }
}

function notifyFields(
  notify: unknown,
  keywords: unknown
): Pick<WorkLinkedSource, 'notify' | 'notifyKeywords'> {
  const mode = WORK_ROOM_NOTIFY_MODES.find((entry) => entry === notify)
  const words = normalizeNotifyKeywords(keywords)
  return {
    ...(mode ? { notify: mode } : {}),
    ...(words.length > 0 ? { notifyKeywords: words } : {})
  }
}

/** Rebuilt field by field so unknown keys never reach disk; the first of a (connector, source, ref) wins. */
export function normalizeWorkLinkedSources(value: unknown): WorkLinkedSource[] {
  if (!Array.isArray(value)) {
    return []
  }
  const seen = new Set<string>()
  const sources: WorkLinkedSource[] = []
  for (const entry of value) {
    const source = normalizeWorkLinkedSource(entry)
    if (!source) {
      continue
    }
    const key = JSON.stringify([source.connectorId, source.source, source.ref])
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    sources.push(source)
    if (sources.length === WORK_LINKED_SOURCES_MAX) {
      break
    }
  }
  return sources
}

/**
 * For writers other than the user's screen (the runtime RPC): rooms may be relinked,
 * but each keeps the direct sending it has, and a new one starts off (23 S2).
 * `keepNotify`: the notice settings are the user's too, so an agent's write keeps
 * the stored ones; the screen passes false because its form edits them.
 */
export function keepStoredDirectSend<T extends WorkLinkedSource>(
  next: readonly T[],
  stored: readonly WorkLinkedSource[],
  keepNotify = true
): T[] {
  return next.map((source) => {
    const kept = stored.find(
      (entry) =>
        entry.connectorId === source.connectorId &&
        entry.source === source.source &&
        entry.ref === source.ref
    )
    const notifySource = keepNotify ? kept : source
    const { notify: _notify, notifyKeywords: _keywords, ...rest } = source
    return {
      ...rest,
      allowDirectSend: kept?.allowDirectSend ?? false,
      ...notifyFields(notifySource?.notify, notifySource?.notifyKeywords)
    } as T
  })
}

/** The screen's save: direct sending stays as stored; the notice settings come from the form. */
export function withStoredDirectSend<U extends { linkedSources?: WorkLinkedSource[] }>(
  updates: U,
  stored: readonly WorkLinkedSource[] | undefined
): U {
  return updates.linkedSources
    ? {
        ...updates,
        linkedSources: keepStoredDirectSend(updates.linkedSources, stored ?? [], false)
      }
    : updates
}

/** `notify: mentions  keywords: 배포,장애`; the keywords print in the form `room-config --keywords` takes. */
export function formatRoomNotify(
  notify: WorkRoomNotifyMode,
  keywords: readonly string[] | undefined
): string {
  const words = keywords && keywords.length > 0 ? `  keywords: ${keywords.join(',')}` : ''
  return `notify: ${notify}${words}`
}

/** Tells the PM before a send whether it goes out or becomes a draft for the user's review. */
export function formatDirectSend(allowDirectSend: boolean | undefined): string {
  return `direct send: ${allowDirectSend ? 'on' : 'off'}`
}

/** The `Linked sources:` block of `work show` / `work context`; empty when nothing is linked. */
export function formatWorkLinkedSources(
  sources:
    | readonly Pick<WorkLinkedSource, 'label' | 'kind' | 'ref' | 'allowDirectSend'>[]
    | undefined
): string[] {
  if (!sources || sources.length === 0) {
    return []
  }
  return [
    'Linked sources:',
    // Why: connectors may send a blank room name, and a bare kind line tells the PM nothing.
    ...sources.map(
      (source) =>
        `  - ${source.label || source.ref} (${source.kind})  ref=${source.ref}  ${formatDirectSend(source.allowDirectSend)}`
    ),
    // Why: work show is how an existing Work's PM learns the rooms exist, so it names the commands too.
    '  Search and read: orca work room-search --query <words> · orca work room-read --room <ref> --around <id>'
  ]
}
