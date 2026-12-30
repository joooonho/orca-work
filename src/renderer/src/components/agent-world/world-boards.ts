import type { WorldResident } from '../../../../shared/agent-world-model'
import type { TimelineEntry } from './world-timeline'

/**
 * What the office boards show, derived from the timeline (so replay shows the
 * boards as they were): the latest meeting per floor, recent messenger posts,
 * and the PM's document-box sessions.
 */

export type MeetingNote = { topic: string; at: number; convener: string; size: number }
export type RoomPostNote = { seq: number; text: string; at: number; author: string }
export type DocSessionNote = { paneKey: string; title: string; state: string; pm: boolean }
export type FloorBoards = {
  meeting: MeetingNote | null
  posts: RoomPostNote[]
  docSessions: DocSessionNote[]
}

export const BOARD_POSTS = 3

function emptyBoards(): FloorBoards {
  return { meeting: null, posts: [], docSessions: [] }
}

export function buildFloorBoards(
  entries: readonly TimelineEntry[],
  residents: readonly WorldResident[],
  upTo: number
): Map<number, FloorBoards> {
  const floorOf = new Map(residents.map((r) => [r.paneKey, r.floor]))
  const boards = new Map<number, FloorBoards>()
  const boardFor = (floor: number): FloorBoards => {
    const board = boards.get(floor) ?? emptyBoards()
    boards.set(floor, board)
    return board
  }
  for (const entry of entries) {
    if (entry.at > upTo) {
      break
    }
    const event = entry.event
    if (event.kind === 'meeting') {
      const floor = floorOf.get(event.ids[0] ?? '')
      if (floor !== undefined) {
        boardFor(floor).meeting = {
          topic: event.topic,
          at: entry.at,
          convener: event.ids[0],
          size: event.ids.length
        }
      }
    } else if (event.kind === 'room-post') {
      const floor = floorOf.get(event.id)
      if (floor !== undefined) {
        const board = boardFor(floor)
        board.posts = [
          { seq: entry.seq, text: event.text, at: entry.at, author: event.id },
          ...board.posts
        ].slice(0, BOARD_POSTS)
      }
    }
  }
  for (const r of residents) {
    if (r.role === 'pm' || r.role === 'pm-staff') {
      boardFor(r.floor).docSessions.push({
        paneKey: r.paneKey,
        title: r.card.task || r.card.displayName || r.card.worktreeName,
        state: r.card.dotState,
        pm: r.role === 'pm'
      })
    }
  }
  return boards
}
