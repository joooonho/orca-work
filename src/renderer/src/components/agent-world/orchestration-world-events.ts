import type { DashboardCard } from '../../../../shared/dashboard-snapshot'

/** The subset of orchestration MessageRow the world needs (renderer-safe copy). */
export type WorldMessageRow = {
  from_handle: string
  to_handle: string
  subject: string
  body?: string
  type: string
  sequence: number
  sender_pane_key?: string | null
}

/** `call`: the message reports back to a dispatcher, so it plays as a phone call. */
export type WorldConversation = {
  from: string
  to: string
  text: string
  reply: string
  call?: boolean
}

/** Message types that answer an earlier dispatch rather than start new work. */
const REPLY_TYPES = new Set(['worker_done', 'merge_ready', 'escalation', 'status'])

const REPLY_BY_TYPE: Record<string, string> = {
  dispatch: '👍',
  worker_done: '✅',
  merge_ready: '🚀',
  escalation: '⚠️',
  handoff: '🤝',
  decision_gate: '🤔',
  status: '👀'
}

const MAX_BUBBLE_CHARS = 140
/** The room watcher's sender prefix (`room:<ref>`): a messenger room, not an agent. */
const ROOM_SENDER_PREFIX = 'room:'

/** A new-messages notice from a linked messenger room to a PM; plays at the messenger board. */
export type WorldRoomNotice = { id: string; text: string; workId?: string }

function resolvePaneKey(handle: string, cards: readonly DashboardCard[]): string | null {
  return cards.find((card) => card.terminalHandle === handle)?.paneKey ?? null
}

export function isWorldMessageRow(value: unknown): value is WorldMessageRow {
  if (!value || typeof value !== 'object') {
    return false
  }
  const row = value as Record<string, unknown>
  return (
    typeof row.from_handle === 'string' &&
    typeof row.to_handle === 'string' &&
    typeof row.subject === 'string' &&
    typeof row.type === 'string' &&
    typeof row.sequence === 'number'
  )
}

/**
 * Turn inbox rows newer than `afterSequence` into walk-over conversations.
 * Heartbeats and rows whose handles map to no visible agent are skipped.
 */
export function conversationsFromMessages(
  rows: readonly WorldMessageRow[],
  cards: readonly DashboardCard[],
  afterSequence: number
): { conversations: WorldConversation[]; roomNotices: WorldRoomNotice[]; lastSequence: number } {
  let lastSequence = afterSequence
  const conversations: WorldConversation[] = []
  const roomNotices: WorldRoomNotice[] = []
  const fresh = rows
    .filter((row) => row.sequence > afterSequence)
    .sort((a, b) => a.sequence - b.sequence)
  for (const row of fresh) {
    lastSequence = Math.max(lastSequence, row.sequence)
    if (row.type === 'heartbeat') {
      continue
    }
    if (row.from_handle.startsWith(ROOM_SENDER_PREFIX)) {
      const card = cards.find((c) => c.terminalHandle === row.to_handle)
      if (card) {
        const text = `📩 ${row.subject || 'Messenger'}`.slice(0, MAX_BUBBLE_CHARS)
        roomNotices.push({
          id: card.paneKey,
          text,
          ...(card.workId ? { workId: card.workId } : {})
        })
      }
      continue
    }
    const senderKey = row.sender_pane_key ?? null
    const from =
      (senderKey && cards.some((c) => c.paneKey === senderKey) ? senderKey : null) ??
      resolvePaneKey(row.from_handle, cards)
    const to = resolvePaneKey(row.to_handle, cards)
    if (!from || !to || from === to) {
      continue
    }
    const text = (row.subject || row.body || row.type).trim().slice(0, MAX_BUBBLE_CHARS)
    const reply = REPLY_BY_TYPE[row.type] ?? '👍'
    conversations.push(
      REPLY_TYPES.has(row.type) ? { from, to, text, reply, call: true } : { from, to, text, reply }
    )
  }
  return { conversations, roomNotices, lastSequence }
}

/** `pm`: a PM's briefing in its floor's room B; `boardroom`: cross-Work, top-floor boardroom. */
export type WorldMeetingRoom = 'pm' | 'boardroom'

export type WorldMeeting = { ids: string[]; topic: string; room: WorldMeetingRoom }

/**
 * Turn one poll of messages into meetings and desk visits:
 * - Anyone (PM or not) messaging two or more distinct PMs calls an executive
 *   meeting in the boardroom, chaired by the sender.
 * - A PM messaging two or more of its own (non-PM) agents briefs them in room B.
 * - When a PM's recipients mix PMs and its own agents, the executive meeting
 *   takes the PMs and the agents are judged on their own: two or more still get
 *   a room-B briefing (the team gathers there while the PM chairs upstairs; the
 *   PM's errand is already taken), a single one stays a desk visit.
 * Everything else stays a desk visit.
 */
export function planWorldEvents(
  conversations: readonly WorldConversation[],
  pmIds: ReadonlySet<string>
): { conversations: WorldConversation[]; meetings: WorldMeeting[] } {
  const bySender = new Map<string, WorldConversation[]>()
  for (const c of conversations) {
    bySender.set(c.from, [...(bySender.get(c.from) ?? []), c])
  }
  const meetings: WorldMeeting[] = []
  const absorbed = new Set<WorldConversation>()
  for (const [sender, list] of bySender) {
    const toPms = list.filter((c) => pmIds.has(c.to))
    const pms = [...new Set(toPms.map((c) => c.to))]
    if (pms.length >= 2) {
      meetings.push({ ids: [sender, ...pms], topic: toPms[0].text, room: 'boardroom' })
      toPms.forEach((c) => absorbed.add(c))
    }
    if (!pmIds.has(sender)) {
      continue
    }
    const toTeam = list.filter((c) => !pmIds.has(c.to))
    const team = [...new Set(toTeam.map((c) => c.to))]
    if (team.length >= 2) {
      meetings.push({ ids: [sender, ...team], topic: toTeam[0].text, room: 'pm' })
      toTeam.forEach((c) => absorbed.add(c))
    }
  }
  return { conversations: conversations.filter((c) => !absorbed.has(c)), meetings }
}
