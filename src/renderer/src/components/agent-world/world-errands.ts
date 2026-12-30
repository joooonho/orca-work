import {
  deskDestination,
  ROOM_BOARD_SPOT,
  roomDestination,
  type MeetingRoomPlan,
  type WorldDestination
} from '../../../../shared/agent-world-office-layout'
import type { WorldResident } from '../../../../shared/agent-world-model'
import { DESK_GOAL_KEYS } from './world-character-goals'
import type { CharacterSim, Errand } from './world-simulation-types'

/** Errand builders: where a character goes for a talk, a meeting, or a messenger post. */

const TALK_SECONDS = 7
const MEETING_SECONDS = 14
const POST_SECONDS = 6

/** Sender visits the receiver's desk (or wherever they are standing) to talk. */
export function conversationErrand(
  to: CharacterSim,
  receiver: WorldResident,
  toId: string,
  text: string,
  reply: string,
  now: number
): Errand {
  const atDesk = DESK_GOAL_KEYS.has(to.goalKey)
  const destination: WorldDestination = atDesk
    ? deskDestination(receiver.floor, receiver.desk, 'visitor')
    : {
        floor: to.destination.floor,
        point: { x: to.destination.point.x + 0.8, z: to.destination.point.z + 0.5 },
        approach: to.destination.approach
      }
  return {
    key: `talk:${toId}:${now}`,
    destination,
    pose: 'talk',
    facing: Math.atan2(
      to.destination.point.x - destination.point.x,
      to.destination.point.z - destination.point.z
    ),
    until: TALK_SECONDS,
    started: false,
    say: text,
    partnerId: toId,
    reply
  }
}

/** Seat `seatIndex` of a meeting room; null once the room is full. */
export function meetingErrand(
  floor: number,
  room: MeetingRoomPlan & { seatFacings?: readonly number[] },
  seatIndex: number,
  topic: string,
  now: number
): Errand | null {
  const seat = room.seats[seatIndex]
  if (!seat) {
    return null
  }
  // Why: regular rooms seat people along both sides; the boardroom names each seat's yaw.
  const sideFacing = seat.x < (room.minX + room.maxX) / 2 ? Math.PI / 2 : -Math.PI / 2
  return {
    key: `meet:${room.id}:${now}`,
    destination: roomDestination(floor, room.door, seat),
    pose: 'sit-relax',
    facing: room.seatFacings?.[seatIndex] ?? sideFacing,
    until: MEETING_SECONDS,
    started: false,
    say: seatIndex === 0 ? topic : undefined
  }
}

/** The PM walks to the messenger board by the elevators and posts. */
export function roomPostErrand(floor: number, text: string, now: number): Errand {
  return {
    key: `post:${now}`,
    destination: {
      floor,
      point: ROOM_BOARD_SPOT,
      approach: [{ x: ROOM_BOARD_SPOT.x, z: ROOM_BOARD_SPOT.z - 1.2 }]
    },
    pose: 'talk',
    facing: ROOM_BOARD_SPOT.facing,
    until: POST_SECONDS,
    started: false,
    say: text
  }
}
