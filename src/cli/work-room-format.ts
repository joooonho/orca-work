import type {
  WorkRoomAttachView,
  WorkRoomCoverage,
  WorkRoomFailure,
  WorkRoomIdentity,
  WorkRoomLoadJob,
  WorkRoomMessage,
  WorkRoomReadView,
  WorkRoomSearchView,
  WorkRoomsView,
  WorkRoomSyncReport
} from '../shared/work-room-types'
import { formatDirectSend, formatRoomNotify } from '../shared/work-linked-sources'
import { formatAttachmentSize, workRoomMessageMarker } from '../shared/work-room-message-marker'
import type { WorkRoomMessageId } from '../shared/work-room-message-id'
import { WORK_ROOM_LINK_PATHS } from '../shared/work-room-links'

/** Text output only; `--json` always carries the whole body. */
export const WORK_ROOM_TEXT_BODY_LIMIT = 2000
const DEFAULT_LOAD_DAYS = 30
const DAY_MS = 24 * 60 * 60 * 1000

/** `--group` is echoed into printed commands only when the user passed it, so env-resolved PMs see short commands. */
export type WorkRoomCommandContext = { group?: string }

export function workRoomCommand(context: WorkRoomCommandContext, args: string): string {
  return `orca work ${args}${context.group ? ` --group ${context.group}` : ''}`
}

/** `MM-DD HH:MM` straight from the portal's `+09:00` stamp, so the CLI host's time zone never shifts it. */
export function formatRoomTime(at: string | null): string {
  const match = at ? /^\d{4}-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(at) : null
  return match ? `${match[1]}-${match[2]} ${match[3]}:${match[4]}` : '??-?? ??:??'
}

export function formatRoomCoverage(coverage: WorkRoomCoverage | null): string {
  if (!coverage) {
    return 'not cached yet'
  }
  const end = coverage.reachedPortalEnd ? ', reaches the oldest message the portal keeps' : ''
  if (!coverage.from) {
    return `cached up to ${coverage.to.slice(0, 10)}, no messages${end}`
  }
  return `cached ${coverage.from.slice(0, 10)} → ${coverage.to.slice(0, 10)}, ${coverage.count} messages${end}`
}

function roomName(room: WorkRoomIdentity): string {
  return room.label || room.ref
}

function formatBody(
  message: WorkRoomMessage,
  ref: string,
  context: WorkRoomCommandContext
): string {
  const marker = workRoomMessageMarker(message)
  if (marker !== null) {
    return marker
  }
  // Why: code points, so a cut never splits an emoji's surrogate pair.
  const chars = Array.from(message.text)
  const body =
    chars.length > WORK_ROOM_TEXT_BODY_LIMIT
      ? `${chars.slice(0, WORK_ROOM_TEXT_BODY_LIMIT).join('')}…(잘림, ${workRoomCommand(context, `room-read --room ${ref} --around ${message.id} --json`)} 으로 전문)`
      : message.text
  // Why: a multi-line body stays visibly inside its message instead of reading as new lines.
  return body.replace(/\r?\n/g, '\n      ')
}

/** `<id> <MM-DD HH:MM> <sender>: <body>`; the user's own message reads `(me)`. */
export function formatRoomMessage(
  message: WorkRoomMessage,
  ref: string,
  context: WorkRoomCommandContext = {}
): string {
  const who = message.mine ? '(me)' : message.sender
  return `${message.id} ${formatRoomTime(message.at)} ${who}: ${formatBody(message, ref, context)}`
}

/** One line naming the fetch command, only when the printed messages carry an attachment. */
function attachHint(
  messages: readonly WorkRoomMessage[],
  room: string,
  context: WorkRoomCommandContext
): string[] {
  return messages.some((message) => message.attachment)
    ? [`Attach: ${workRoomCommand(context, `room-attach --room ${room} --id <id>`)}`]
    : []
}

function formatSyncSkip(sync: WorkRoomSyncReport): string[] {
  return sync.status === 'skipped' ? [`  catch-up skipped (${sync.reason}): ${sync.message}`] : []
}

function formatRoomHeader(
  room: WorkRoomIdentity & { coverage: WorkRoomCoverage | null; sync: WorkRoomSyncReport }
): string[] {
  return [
    `[${roomName(room)}] ${room.kind}  room=${room.ref}  ${formatRoomCoverage(room.coverage)}`,
    ...formatSyncSkip(room.sync)
  ]
}

export function formatWorkRoomFailure(failure: Omit<WorkRoomFailure, 'ok'>): string {
  return `${failure.reason} (${failure.errorKind}): ${failure.message}`
}

export function formatWorkRooms(view: WorkRoomsView, context: WorkRoomCommandContext = {}): string {
  const lines = [`Work: ${view.group.name} (${view.group.id})  status: ${view.group.status}`]
  if (view.rooms.length === 0) {
    lines.push(`No messenger rooms are linked to this Work; ${WORK_ROOM_LINK_PATHS}.`)
    return lines.join('\n')
  }
  lines.push(`Linked messenger rooms (${view.rooms.length}):`)
  for (const room of view.rooms) {
    const coverage = room.coverage
      ? formatRoomCoverage(room.coverage)
      : 'cache not read since the app started'
    lines.push(
      `  - ${roomName(room)} (${room.kind})  room=${room.ref}  ${formatDirectSend(room.allowDirectSend)}  ${formatRoomNotify(room.notify, room.notifyKeywords)}  ${coverage}`
    )
  }
  lines.push(
    `Search: ${workRoomCommand(context, 'room-search --query <words> [--room <room>]')}`,
    `Read:   ${workRoomCommand(context, 'room-read --room <room> (--around <id> | --since <YYYY-MM-DD> | --before <id>)')}`
  )
  return lines.join('\n')
}

function daysSince(since: string, coverage: WorkRoomCoverage): number {
  const span =
    Date.parse(`${coverage.to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${since}T00:00:00Z`)
  return Number.isFinite(span) ? Math.max(1, Math.round(span / DAY_MS) + 1) : DEFAULT_LOAD_DAYS
}

/** Rooms whose cache may start after the conversation the PM is looking for. */
function loadHints(
  view: WorkRoomSearchView,
  since: string | undefined,
  context: WorkRoomCommandContext
): string[] {
  return view.rooms.flatMap((room) => {
    const coverage = room.coverage
    if (!coverage || coverage.reachedPortalEnd) {
      return []
    }
    const startsLater = Boolean(since && coverage.from && since < coverage.from.slice(0, 10))
    if (view.matched > 0 && !startsLater) {
      return []
    }
    const days = since ? daysSince(since, coverage) : DEFAULT_LOAD_DAYS
    return [
      `Older than the cache of ${room.ref}? ${workRoomCommand(context, `room-load --room ${room.ref} --days ${days} --wait`)}`
    ]
  })
}

export function formatWorkRoomSearch(
  view: WorkRoomSearchView,
  options: { since?: string; context?: WorkRoomCommandContext } = {}
): string {
  const context = options.context ?? {}
  const scope = `${view.rooms.length} linked room${view.rooms.length === 1 ? '' : 's'}`
  const summary =
    view.matched === 0
      ? 'no matches in the cached messages'
      : view.truncated
        ? `showing ${view.hits.length} of ${view.matched} matches, newest first`
        : `${view.matched} match${view.matched === 1 ? '' : 'es'}, newest first`
  const lines = [`Search "${view.query}" in ${scope}: ${summary}`]
  for (const room of view.rooms) {
    lines.push(...formatRoomHeader(room))
  }
  const names = new Map(view.rooms.map((room) => [room.ref, roomName(room)]))
  for (const hit of view.hits) {
    lines.push('', `[${names.get(hit.room) ?? hit.room}] room=${hit.room}`)
    for (const message of hit.before) {
      lines.push(`  ${formatRoomMessage(message, hit.room, context)}`)
    }
    lines.push(`> ${formatRoomMessage(hit.message, hit.room, context)}`)
    for (const message of hit.after) {
      lines.push(`  ${formatRoomMessage(message, hit.room, context)}`)
    }
  }
  lines.push('')
  if (view.hits.length > 0) {
    lines.push(
      `Read around a match: ${workRoomCommand(context, 'room-read --room <room> --around <id>')}`
    )
  }
  lines.push(
    ...attachHint(
      view.hits.flatMap((hit) => [...hit.before, hit.message, ...hit.after]),
      '<room>',
      context
    )
  )
  if (view.truncated) {
    lines.push('More matches: narrow with --since/--until or --room, or raise --limit (max 200).')
  }
  lines.push(...loadHints(view, options.since, context))
  return lines.join('\n').trimEnd()
}

export function formatWorkRoomRead(
  view: WorkRoomReadView,
  options: { around?: WorkRoomMessageId; context?: WorkRoomCommandContext } = {}
): string {
  const context = options.context ?? {}
  const { room, messages } = view
  const lines = formatRoomHeader(room)
  if (messages.length === 0) {
    lines.push(room.coverage ? 'No cached messages in this range.' : 'The cache is empty.')
  } else {
    const first = formatRoomTime(messages[0].at)
    const last = formatRoomTime(messages.at(-1)!.at)
    lines.push(`${messages.length} messages, ${first} → ${last}, oldest first`)
    for (const message of messages) {
      const line = formatRoomMessage(message, room.ref, context)
      lines.push(
        options.around === undefined ? line : `${message.id === options.around ? '>' : ' '} ${line}`
      )
    }
  }
  lines.push(...attachHint(messages, room.ref, context))
  if (view.nextBefore !== null) {
    lines.push(
      `Older: ${workRoomCommand(context, `room-read --room ${room.ref} --before ${view.nextBefore}`)}`
    )
  } else if (room.coverage?.reachedPortalEnd) {
    lines.push('Nothing older: this reaches the oldest message the portal keeps.')
  } else {
    lines.push(
      `Nothing older is cached. Load more: ${workRoomCommand(context, `room-load --room ${room.ref} --days ${DEFAULT_LOAD_DAYS} --wait`)}`
    )
  }
  return lines.join('\n')
}

export function formatWorkRoomLoadStart(
  start: { job: WorkRoomLoadJob; alreadyRunning: boolean },
  context: WorkRoomCommandContext = {}
): string {
  const { job } = start
  const what = `${roomName(job.room)} (room=${job.room.ref})`
  const head = start.alreadyRunning
    ? `A load of ${what} is already running (${job.days} days): job ${job.id}`
    : `Loading ${job.days} days of ${what} in the app: job ${job.id}`
  return [
    head,
    `Wait for it: ${workRoomCommand(context, `room-load --room ${job.room.ref} --days ${job.days} --wait`)}`
  ].join('\n')
}

export function formatWorkRoomLoadJob(job: WorkRoomLoadJob, waitedMs: number): string {
  const what = `${roomName(job.room)} (room=${job.room.ref})`
  if (job.state === 'running') {
    return `Still loading ${what} after ${Math.round(waitedMs / 1000)} s: job ${job.id}. Run the same command with --wait again to keep waiting.`
  }
  if (job.state === 'failed' || !job.result) {
    return `room-load of ${what} failed: ${job.failure ? formatWorkRoomFailure(job.failure) : 'unknown error'}`
  }
  const { added, coverage, durationMs } = job.result
  return [
    `Loaded ${what}: ${added.older} older, ${added.newer} new in ${(durationMs / 1000).toFixed(1)} s`,
    formatRoomCoverage(coverage)
  ].join('\n')
}

export function formatWorkRoomAttach(view: WorkRoomAttachView): string {
  const what = `${view.name} (${formatAttachmentSize(view.size)})`
  const head = view.reused
    ? `Already saved ${what} from message ${view.id} in ${roomName(view.room)} (room=${view.room.ref}):`
    : `Saved ${what} from message ${view.id} in ${roomName(view.room)} (room=${view.room.ref}):`
  return [
    head,
    view.path,
    ...(view.image ? ['It is an image: open this path with Read to see it.'] : [])
  ].join('\n')
}
