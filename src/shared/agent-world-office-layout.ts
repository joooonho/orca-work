/**
 * Fixed floor plan for the Agent World office. Every floor shares the same plan
 * (core + meeting rooms + pantry on the north side, open-plan desk pods on the
 * south side) so placement and walking routes stay pure and testable.
 * Units are meters; x runs west→east, z runs north→south, y is up.
 */

export type WorldPoint = { x: number; z: number }
export type WorldFloorPoint = WorldPoint & { floor: number }

export const FLOOR_WIDTH = 30
export const FLOOR_DEPTH = 20
export const FLOOR_HEIGHT = 3.6
export const FLOOR_MIN_X = -FLOOR_WIDTH / 2
export const FLOOR_MAX_X = FLOOR_WIDTH / 2
export const FLOOR_MIN_Z = -FLOOR_DEPTH / 2
export const FLOOR_MAX_Z = FLOOR_DEPTH / 2
/** Main east–west hallway every route uses. */
export const CORRIDOR_Z = -3.2
export const CORRIDOR_HALF_WIDTH = 1.1

/** West service core (elevators + stairs). */
export const CORE_MAX_X = -10
export const ELEVATOR_DOORS: readonly WorldPoint[] = [
  { x: CORE_MAX_X, z: -6.4 },
  { x: CORE_MAX_X, z: -2.4 }
]
export const ELEVATOR_LOBBY: WorldPoint = { x: CORE_MAX_X + 1.2, z: CORRIDOR_Z }

export type MeetingRoomPlan = {
  id: string
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  door: WorldPoint
  seats: readonly WorldPoint[]
}

function meetingRoom(id: string, minX: number, maxX: number): MeetingRoomPlan {
  const cx = (minX + maxX) / 2
  const minZ = FLOOR_MIN_Z
  const maxZ = CORRIDOR_Z - CORRIDOR_HALF_WIDTH
  const cz = (minZ + maxZ) / 2
  return {
    id,
    minX,
    maxX,
    minZ,
    maxZ,
    door: { x: cx, z: maxZ + 0.4 },
    seats: [
      { x: cx - 1.1, z: cz - 1 },
      { x: cx + 1.1, z: cz - 1 },
      { x: cx - 1.1, z: cz + 1 },
      { x: cx + 1.1, z: cz + 1 }
    ]
  }
}

export const MEETING_ROOMS: readonly MeetingRoomPlan[] = [
  meetingRoom('meeting-a', CORE_MAX_X, -4.5),
  meetingRoom('meeting-b', -4.5, 1)
]

/** Pantry/lounge on the north-east. */
export const LOUNGE = {
  minX: 1,
  maxX: FLOOR_MAX_X,
  minZ: FLOOR_MIN_Z,
  maxZ: CORRIDOR_Z - CORRIDOR_HALF_WIDTH
} as const

export type LoungeSpot = WorldPoint & {
  kind: 'sofa' | 'coffee' | 'window' | 'table'
  facing: number
}

export const LOUNGE_SPOTS: readonly LoungeSpot[] = [
  { x: 4.1, z: -8.95, kind: 'sofa', facing: 0 },
  { x: 5.2, z: -8.95, kind: 'sofa', facing: 0 },
  { x: 6.3, z: -8.95, kind: 'sofa', facing: 0 },
  { x: 1.85, z: -6.2, kind: 'sofa', facing: Math.PI / 2 },
  { x: 13.2, z: -8.6, kind: 'coffee', facing: Math.PI },
  { x: 12.0, z: -8.6, kind: 'coffee', facing: Math.PI },
  { x: 9.6, z: -6.6, kind: 'table', facing: Math.PI / 2 },
  { x: 11.4, z: -6.6, kind: 'table', facing: -Math.PI / 2 },
  { x: 9.6, z: -5.2, kind: 'table', facing: Math.PI / 2 },
  { x: 14.3, z: -5.6, kind: 'window', facing: Math.PI / 2 }
]

export const WINDOW_SPOTS: readonly WorldPoint[] = [
  { x: -6, z: 9.3 },
  { x: 0, z: 9.3 },
  { x: 6, z: 9.3 },
  { x: 12, z: 9.3 },
  { x: 14.3, z: 3 }
]

/** Open-plan desk pods: 4 desks each (2×2, facing pairs). */
export const POD_COLUMNS = [-6.4, -0.8, 4.8, 10.4] as const
export const POD_ROWS = [1.4, 6.4] as const
export const PODS_PER_FLOOR = POD_COLUMNS.length * POD_ROWS.length
export const SEATS_PER_POD = 4
const POD_AISLE_OFFSET = 2.8
const SEAT_X_OFFSET = 0.85
const SEAT_Z_OFFSET = 1.3
const STAND_EXTRA_Z = 0.65

export function podCenter(podIndex: number): WorldPoint {
  const col = podIndex % POD_COLUMNS.length
  const row = Math.floor(podIndex / POD_COLUMNS.length) % POD_ROWS.length
  return { x: POD_COLUMNS[col], z: POD_ROWS[row] }
}

export type DeskSeat = {
  /** Chair position the agent sits at. */
  seat: WorldPoint
  /** Where a blocked/waiting agent stands (behind the chair). */
  stand: WorldPoint
  /** Where a visitor stands to talk to this desk's owner. */
  visitor: WorldPoint
  /** Desk aisle x used to enter/leave the pod. */
  aisleX: number
  /** Yaw that faces the monitor. */
  facing: number
  /** Doorway to pass through first, for desks inside an enclosed room. */
  door?: WorldPoint
}

export function deskSeat(podIndex: number, seatIndex: number): DeskSeat {
  const center = podCenter(podIndex)
  const col = seatIndex % 2
  const north = Math.floor(seatIndex / 2) % 2 === 0
  const x = center.x + (col === 0 ? -SEAT_X_OFFSET : SEAT_X_OFFSET)
  const sign = north ? -1 : 1
  const z = center.z + sign * SEAT_Z_OFFSET
  return {
    seat: { x, z },
    stand: { x, z: z + sign * STAND_EXTRA_Z },
    visitor: { x: x + (col === 0 ? -0.75 : 0.75), z: z + sign * 0.35 },
    aisleX: center.x + (col === 0 ? -POD_AISLE_OFFSET : POD_AISLE_OFFSET),
    // Why: three.js yaw 0 faces +z, so north-row chairs (facing +z) use 0.
    facing: north ? 0 : Math.PI
  }
}

/** Every routable place declares how it is reached from the corridor. */
export type WorldDestination = {
  floor: number
  point: WorldPoint
  /** Ordered approach points from the corridor to `point` (corridor excluded). */
  approach: readonly WorldPoint[]
}

export function deskDestination(
  floor: number,
  seat: DeskSeat,
  target: 'seat' | 'stand' | 'visitor'
): WorldDestination {
  const point = seat[target]
  const aisle = { x: seat.aisleX, z: point.z }
  return { floor, point, approach: seat.door ? [seat.door, aisle] : [aisle] }
}

/**
 * Work floors: meeting room A becomes the PM's glass office, pod 0 (right
 * across the corridor) seats the PM's other 문서함 sessions, and meeting
 * room B hosts PM-led meetings.
 */
export const PM_OFFICE = MEETING_ROOMS[0]
export const PM_MEETING_ROOM_INDEX = 1
export const PM_STAFF_POD = 0
/** Kiosk the PM walks to when it posts to a messenger room (work-room send). */
export const ROOM_BOARD_SPOT: WorldPoint & { facing: number } = {
  x: CORE_MAX_X + 0.8,
  z: -0.8,
  facing: -Math.PI / 2
}

export function pmDesk(): DeskSeat {
  const cx = (PM_OFFICE.minX + PM_OFFICE.maxX) / 2
  const x = PM_OFFICE.minX + 1.4
  return {
    seat: { x, z: -8.3 },
    stand: { x, z: -8.95 },
    visitor: { x, z: -6.45 },
    // Why: walk down the open east half of the office so routes skirt the desk.
    aisleX: cx + 0.6,
    facing: 0,
    door: PM_OFFICE.door
  }
}

/** Sub-agents work standing at small high tables on the ends of their parent's pod. */
export const JUNIOR_SLOTS_PER_POD = 8
const JUNIOR_ROW_Z = [-0.6, 0.6, -1.8, 1.8] as const
const JUNIOR_X_OFFSET = 2.5

export function juniorSpot(podIndex: number, slot: number): DeskSeat {
  const center = podCenter(podIndex)
  const side = slot % 2 === 0 ? -1 : 1
  const rowZ = JUNIOR_ROW_Z[Math.floor(slot / 2) % JUNIOR_ROW_Z.length]
  const row = rowZ < 0 ? -1 : 1
  const x = center.x + side * JUNIOR_X_OFFSET
  const z = center.z + rowZ
  return {
    seat: { x, z },
    stand: { x: x + side * 0.3, z },
    visitor: { x, z: z + row * 0.75 },
    aisleX: center.x + side * POD_AISLE_OFFSET,
    // Face the pod: the west end looks east (+x).
    facing: side < 0 ? Math.PI / 2 : -Math.PI / 2
  }
}

/** Where a junior's high table stands, between the junior and the pod. */
export function juniorTable(podIndex: number, slot: number): WorldPoint {
  const spot = juniorSpot(podIndex, slot)
  const side = slot % 2 === 0 ? -1 : 1
  return { x: spot.seat.x - side * 0.42, z: spot.seat.z }
}

export function roomDestination(
  floor: number,
  door: WorldPoint,
  point: WorldPoint
): WorldDestination {
  return { floor, point, approach: [door] }
}

export function loungeDestination(floor: number, point: WorldPoint): WorldDestination {
  return { floor, point, approach: [{ x: point.x, z: LOUNGE.maxZ + 0.2 }] }
}

/**
 * Route between two destinations: back out to the corridor, walk the hallway
 * (via the elevator lobby when floors differ), then approach the target.
 * Elevator rides show up as consecutive points with different `floor`s.
 */
export function planRoute(from: WorldDestination, to: WorldDestination): WorldFloorPoint[] {
  const route: WorldFloorPoint[] = []
  const push = (floor: number, p: WorldPoint): void => {
    const last = route.at(-1)
    if (last && last.floor === floor && Math.hypot(last.x - p.x, last.z - p.z) < 0.01) {
      return
    }
    route.push({ floor, x: p.x, z: p.z })
  }
  for (const p of from.approach.toReversed()) {
    push(from.floor, p)
  }
  const exitX = from.approach[0]?.x ?? from.point.x
  push(from.floor, { x: exitX, z: CORRIDOR_Z })
  if (from.floor !== to.floor) {
    push(from.floor, ELEVATOR_LOBBY)
    push(to.floor, ELEVATOR_LOBBY)
  }
  const entryX = to.approach[0]?.x ?? to.point.x
  push(to.floor, { x: entryX, z: CORRIDOR_Z })
  for (const p of to.approach) {
    push(to.floor, p)
  }
  push(to.floor, to.point)
  return route
}
