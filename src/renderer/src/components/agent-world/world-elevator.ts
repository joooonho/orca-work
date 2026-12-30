import {
  CORE_MAX_X,
  ELEVATOR_DOORS,
  type WorldFloorPoint
} from '../../../../shared/agent-world-office-layout'
import { hashString } from './world-character-goals'

/**
 * Elevator choreography for floor changes: walk up to a door, doors close, the
 * rider vanishes, then on the destination floor the doors open and they step out.
 */

/** Spot just outside the doors where riders wait and step out. */
const DOOR_FRONT_OFFSET = 0.35
/** Doors close behind the rider this long after they reach the door. */
export const BOARD_SECONDS = 1.1
/** Travel time per floor, plus a fixed part for acceleration. */
const RIDE_SECONDS_PER_FLOOR = 0.7
const RIDE_SECONDS_BASE = 0.8
/** Rider stands in the opening doorway before walking out. */
export const STEP_OUT_SECONDS = 0.45
/** Door events older than this can no longer move the doors. */
const DOOR_EVENT_TTL = 3

export type ElevatorRide = {
  door: number
  fromFloor: number
  toFloor: number
  hideAt: number
  arriveAt: number
}

export type DoorEvent = { floor: number; door: number; at: number; kind: 'board' | 'arrive' }

export function elevatorDoorFor(id: string): number {
  return hashString(id) % ELEVATOR_DOORS.length
}

export function doorFront(door: number): { x: number; z: number } {
  const d = ELEVATOR_DOORS[door % ELEVATOR_DOORS.length]
  return { x: CORE_MAX_X + DOOR_FRONT_OFFSET, z: d.z }
}

/** Insert the door spot on both floors around every floor change in a route. */
export function withElevatorDoors(
  route: readonly WorldFloorPoint[],
  door: number
): WorldFloorPoint[] {
  const front = doorFront(door)
  const out: WorldFloorPoint[] = []
  route.forEach((point, i) => {
    const prev = route[i - 1]
    if (prev && prev.floor !== point.floor) {
      out.push({ floor: prev.floor, ...front }, { floor: point.floor, ...front })
    }
    out.push(point)
  })
  return out
}

export function planRide(
  door: number,
  fromFloor: number,
  toFloor: number,
  now: number
): ElevatorRide {
  const hideAt = now + BOARD_SECONDS
  const travel = RIDE_SECONDS_BASE + RIDE_SECONDS_PER_FLOOR * Math.abs(toFloor - fromFloor)
  return { door, fromFloor, toFloor, hideAt, arriveAt: hideAt + travel }
}

function ramp(t: number, start: number, length: number): number {
  return Math.min(1, Math.max(0, (t - start) / length))
}

/** 0 = closed, 1 = open, for one door event `dt` seconds after it happened. */
function eventOpenness(kind: DoorEvent['kind'], dt: number): number {
  if (dt < 0) {
    return 0
  }
  if (kind === 'board') {
    return ramp(dt, 0, 0.3) - ramp(dt, 0.45, BOARD_SECONDS - 0.45)
  }
  return ramp(dt, 0, 0.4) - ramp(dt, 1.6, 0.6)
}

export function doorOpenness(
  events: readonly DoorEvent[],
  floor: number,
  door: number,
  now: number
): number {
  let open = 0
  for (const e of events) {
    if (e.floor === floor && e.door === door) {
      open = Math.max(open, eventOpenness(e.kind, now - e.at))
    }
  }
  return open
}

export function pruneDoorEvents(events: readonly DoorEvent[], now: number): DoorEvent[] {
  return events.filter((e) => now - e.at < DOOR_EVENT_TTL)
}
