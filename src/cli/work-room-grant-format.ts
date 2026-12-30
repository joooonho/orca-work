import type {
  WorkRoomGrantChange,
  WorkRoomGrantView,
  WorkRoomGrantsView,
  WorkRoomRevokeView
} from '../shared/work-room-grant-views'
import { workRoomCommand, type WorkRoomCommandContext } from './work-room-format'

function when(ms: number): string {
  const at = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}`
}

function who(grant: WorkRoomGrantView): string {
  if (grant.state === 'live') {
    return grant.handle ?? grant.paneKey
  }
  return `pane ${grant.paneKey}, ${grant.state === 'sleeping' ? 'asleep' : 'not running now'}`
}

function ends(grant: WorkRoomGrantView): string {
  return grant.expiresAt === null
    ? "until that agent's task ends (worker_done), its terminal closes, or it is revoked"
    : `until ${when(grant.expiresAt)}, unless its task ends or its terminal closes first`
}

function describeGrant(grant: WorkRoomGrantView): string {
  const purpose = grant.purpose ? ` — purpose: ${grant.purpose}` : ''
  const origin = grant.origin === 'link' ? 'from room-link' : 'granted'
  return `- ${grant.room}  ${grant.level}  ${who(grant)}  (${origin}; ${ends(grant)})${purpose}`
}

export function formatWorkRoomGranted(
  view: WorkRoomGrantChange,
  context: WorkRoomCommandContext = {}
): string {
  const { grant } = view
  const before = view.previousLevel ? ` (was ${view.previousLevel})` : ''
  const lines = [
    `Granted ${grant.level}${before} on room ${view.room} of Work "${view.group.name}" to ${who(grant)}, ${ends(grant)}.`
  ]
  if (grant.level === 'send') {
    lines.push(
      `Every new message in the room reaches that agent at once, and its \`room-send --room ${view.room}\` goes out without the user's review.`
    )
  } else {
    lines.push(
      'Every new message in the room reaches that agent. It reads and decides only; it posts nothing unless the user asks.'
    )
  }
  if (grant.purpose) {
    lines.push(`Purpose (repeated in every notice): ${grant.purpose}`)
  }
  lines.push(
    `Stop it when the user says so: ${workRoomCommand(context, `room-grant --room ${view.room} --revoke`)}`
  )
  return lines.join('\n')
}

export function formatWorkRoomRevoked(view: WorkRoomRevokeView): string {
  if (view.revoked.length === 0) {
    return `No grant on room ${view.room} of Work "${view.group.name}" for that terminal; nothing changed.`
  }
  return [
    `Revoked ${view.revoked.length} grant(s) on room ${view.room} of Work "${view.group.name}":`,
    ...view.revoked.map(describeGrant)
  ].join('\n')
}

export function formatWorkRoomGrants(view: WorkRoomGrantsView): string {
  if (view.grants.length === 0) {
    return `No agent hears about the rooms of Work "${view.group.name}" in real time.`
  }
  return [`Grants of Work "${view.group.name}":`, ...view.grants.map(describeGrant)].join('\n')
}
