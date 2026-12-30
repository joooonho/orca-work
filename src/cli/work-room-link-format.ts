import type {
  WorkRoomIdentity,
  WorkRoomLinkFailure,
  WorkRoomLinkView,
  WorkRoomUnlinkView
} from '../shared/work-room-types'
import {
  formatWorkRoomFailure,
  workRoomCommand,
  type WorkRoomCommandContext
} from './work-room-format'

function describeRoom(room: WorkRoomIdentity): string {
  return `${room.label || room.ref} (${room.kind}, room=${room.ref})`
}

function describeWork(group: WorkRoomLinkView['group']): string {
  return `Work "${group.name}" (${group.id})`
}

function roomCount(count: number): string {
  return `${count} room${count === 1 ? '' : 's'} linked`
}

/** Who hears about the room now (36); nothing from a runtime older than grants. */
function noticeLines(view: WorkRoomLinkView, context: WorkRoomCommandContext): string[] {
  if (view.grant === undefined) {
    return []
  }
  if (view.grant === null) {
    return [
      `No agent hears about this room in real time: it was not linked from a running Orca terminal. When the user asks, give one: ${workRoomCommand(context, `room-grant --room ${view.room.ref} --level read --terminal <handle>`)}`
    ]
  }
  const who = view.grant.handle ?? view.grant.paneKey
  return [`New messages in this room now reach this terminal (${who}, ${view.grant.level}).`]
}

export function formatWorkRoomLinked(
  view: WorkRoomLinkView,
  context: WorkRoomCommandContext = {}
): string {
  const { room } = view
  const search = `Search it: ${workRoomCommand(context, `room-search --query <words> --room ${room.ref}`)}`
  if (view.alreadyLinked) {
    return [
      `${describeRoom(room)} is already linked to ${describeWork(view.group)}; the link did not change.`,
      ...noticeLines(view, context),
      search
    ].join('\n')
  }
  const lines = [
    `Linked ${describeRoom(room)} to ${describeWork(view.group)}: ${roomCount(view.linkedCount)}.`
  ]
  for (const warning of view.warnings) {
    lines.push(`Warning (tell the user as is): ${warning.message}`)
  }
  if (view.load) {
    const { days, jobId } = view.load
    lines.push(
      `Fetching its last ${days} days in the app: job ${jobId}. Wait for it: ${workRoomCommand(context, `room-load --room ${room.ref} --days ${days} --wait`)}`
    )
  } else if (view.loadFailure) {
    lines.push(
      `Its first days were not fetched (${formatWorkRoomFailure(view.loadFailure)}); the link is saved, and the first search catches the room up.`
    )
  }
  lines.push(...noticeLines(view, context), search)
  return lines.join('\n')
}

export function formatWorkRoomLinkFailure(
  failure: WorkRoomLinkFailure,
  context: WorkRoomCommandContext = {}
): string {
  const lines = [formatWorkRoomFailure(failure)]
  const candidates = failure.candidates ?? []
  for (const candidate of candidates) {
    const linked = candidate.linked ? '  [already linked]' : ''
    lines.push(
      `  - ${candidate.label || candidate.ref} (${candidate.kind})  room=${candidate.ref}${linked}`
    )
  }
  if (candidates.length > 0) {
    lines.push(
      `Link the room the user picks: ${workRoomCommand(context, 'room-link --room <ref>')}`
    )
  }
  return lines.join('\n')
}

export function formatWorkRoomUnlinked(view: WorkRoomUnlinkView): string {
  const work = describeWork(view.group)
  if (view.alreadyUnlinked) {
    return `Room ${view.room.ref} is not linked to ${work}; nothing changed.`
  }
  const room =
    view.room.kind !== undefined && view.room.label !== undefined
      ? describeRoom({ ref: view.room.ref, label: view.room.label, kind: view.room.kind })
      : `room=${view.room.ref}`
  const cache = view.cacheReleased
    ? 'Its cache is being cleared.'
    : 'Its cache stays: another unfinished Work still links the room.'
  return `Unlinked ${room} from ${work}: ${roomCount(view.linkedCount)}. ${cache}`
}
