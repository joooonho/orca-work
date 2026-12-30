import {
  deskDestination,
  LOUNGE_SPOTS,
  loungeDestination,
  WINDOW_SPOTS,
  type WorldDestination
} from '../../../../shared/agent-world-office-layout'
import { insideBoardroom } from '../../../../shared/agent-world-boardroom'
import type { WorldResident } from '../../../../shared/agent-world-model'
import type { RestStage } from './world-idle-grace'

export type CharacterPose =
  | 'walk'
  | 'sit-type'
  | 'stand-type'
  | 'sit-relax'
  | 'stand'
  | 'stand-coffee'
  | 'talk'
  /** Just finished, still at the desk: leans back, stretches, scrolls the phone. */
  | 'sit-rest'

export type CharacterGoal = {
  key: string
  destination: WorldDestination
  pose: CharacterPose
  facing: number | null
}

export const RELAX_SPOTS = LOUNGE_SPOTS.filter((s) => s.kind === 'sofa' || s.kind === 'table')
const WANDER_SPOTS = LOUNGE_SPOTS.filter((s) => s.kind === 'coffee' || s.kind === 'window')
// Why: on the top floor the boardroom takes the pantry corner, so those spots are walled in.
const TOP_RELAX_SPOTS = RELAX_SPOTS.filter((s) => !insideBoardroom(s))
const TOP_WANDER_SPOTS = WANDER_SPOTS.filter((s) => !insideBoardroom(s))

/** Goal keys of the places that count as "at their own desk". */
export const DESK_GOAL_KEYS = new Set(['desk', 'stand', 'desk-rest'])
const COFFEE_SPOTS = LOUNGE_SPOTS.filter((s) => s.kind === 'coffee')
const TOP_COFFEE_SPOTS = COFFEE_SPOTS.filter((s) => !insideBoardroom(s))

export function hashString(value: string): number {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) {
    hash = Math.imul(hash ^ value.charCodeAt(i), 16777619)
  }
  return hash >>> 0
}

/**
 * Status → place: working sits at the desk, blocked/waiting stands behind the
 * chair. Done/idle first rest at the desk through the grace period (with one
 * coffee trip), then done relaxes in the lounge and idle wanders.
 */
export function residentGoal(
  resident: WorldResident,
  relaxSlot: number,
  wanderPick: number,
  topFloor: number | null = null,
  stage: RestStage = 'lounge'
): CharacterGoal {
  const seat = resident.desk
  const floor = resident.floor
  const top = floor === topFloor
  const state = resident.card.dotState
  if ((state === 'done' || state === 'idle') && stage !== 'lounge' && stage !== 'active') {
    const spots = top ? TOP_COFFEE_SPOTS : COFFEE_SPOTS
    // Why: on the top floor the pantry may be walled in by the boardroom; then they skip the trip.
    if (stage === 'coffee-trip' && spots.length > 0) {
      const spot = spots[hashString(resident.paneKey) % spots.length]
      return {
        key: 'coffee-trip',
        destination: loungeDestination(floor, spot),
        pose: 'stand-coffee',
        facing: spot.facing
      }
    }
    // Why: sub-agents have no chair at their high table, so they rest standing.
    const sub = resident.role === 'sub' && !resident.seated
    return {
      key: 'desk-rest',
      destination: deskDestination(floor, seat, sub ? 'stand' : 'seat'),
      pose: sub ? 'stand' : 'sit-rest',
      facing: seat.facing
    }
  }
  const relaxSpots = top ? TOP_RELAX_SPOTS : RELAX_SPOTS
  const wanderSpots = top ? TOP_WANDER_SPOTS : WANDER_SPOTS
  switch (resident.card.dotState) {
    case 'working':
      return {
        key: 'desk',
        destination: deskDestination(floor, seat, 'seat'),
        // Sub-agents work standing at their high table.
        pose: resident.role === 'sub' && !resident.seated ? 'stand-type' : 'sit-type',
        facing: seat.facing
      }
    case 'blocked':
    case 'waiting':
      return {
        key: 'stand',
        destination: deskDestination(floor, seat, 'stand'),
        pose: 'stand',
        facing: seat.facing
      }
    case 'done': {
      const spot = relaxSpots[relaxSlot % relaxSpots.length]
      return {
        key: `relax:${relaxSlot}`,
        destination: loungeDestination(floor, spot),
        pose: 'sit-relax',
        facing: spot.facing
      }
    }
    case 'idle': {
      const index = wanderPick % (wanderSpots.length + WINDOW_SPOTS.length)
      if (index < wanderSpots.length) {
        const spot = wanderSpots[index]
        return {
          key: `wander:${index}`,
          destination: loungeDestination(floor, spot),
          pose: 'stand-coffee',
          facing: spot.facing
        }
      }
      const spot = WINDOW_SPOTS[index - wanderSpots.length]
      const southWindow = spot.z > 8
      return {
        key: `wander:${index}`,
        destination: {
          floor,
          point: spot,
          approach: [southWindow ? { x: spot.x, z: spot.z - 1.2 } : { x: spot.x - 1.2, z: spot.z }]
        },
        pose: 'stand',
        // Why: look out of the window the spot sits next to.
        facing: southWindow ? 0 : Math.PI / 2
      }
    }
  }
}
