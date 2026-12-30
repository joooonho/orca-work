import {
  CORRIDOR_HALF_WIDTH,
  CORRIDOR_Z,
  FLOOR_MAX_X,
  FLOOR_MIN_Z,
  type MeetingRoomPlan,
  type WorldPoint
} from './agent-world-office-layout'

/**
 * Executive boardroom on the building's top floor, where cross-Work meetings
 * (one sender briefing two or more PMs) are held. It takes the pantry half of
 * that floor's lounge, so lounge spots inside it are skipped up there.
 */
export type BoardroomPlan = MeetingRoomPlan & {
  /** Yaw per seat: the chair (seat 0) faces down the table, the rows face each other. */
  seatFacings: readonly number[]
  table: { x: number; z: number; length: number }
}

const MIN_X = 8.4
const MAX_Z = CORRIDOR_Z - CORRIDOR_HALF_WIDTH
const TABLE_Z = -7.3
const ROW_XS = [10.4, 11.6, 12.8, 14] as const

export const BOARDROOM: BoardroomPlan = {
  id: 'boardroom',
  minX: MIN_X,
  maxX: FLOOR_MAX_X,
  minZ: FLOOR_MIN_Z,
  maxZ: MAX_Z,
  door: { x: 9.4, z: MAX_Z + 0.4 },
  seats: [
    { x: 9.3, z: TABLE_Z },
    ...ROW_XS.flatMap((x) => [
      { x, z: TABLE_Z - 1 },
      { x, z: TABLE_Z + 1 }
    ])
  ],
  // Why: furniture yaw rotates +z, so 0 looks south and π looks north across the table.
  seatFacings: [Math.PI / 2, ...ROW_XS.flatMap(() => [0, Math.PI])],
  table: { x: 12.2, z: TABLE_Z, length: 5 }
}

/** The boardroom sits on the highest floor of the building. */
export function boardroomFloor(floorCount: number): number {
  return Math.max(0, floorCount - 1)
}

export function insideBoardroom(point: WorldPoint): boolean {
  return (
    point.x >= BOARDROOM.minX &&
    point.x <= BOARDROOM.maxX &&
    point.z >= BOARDROOM.minZ &&
    point.z <= BOARDROOM.maxZ
  )
}
