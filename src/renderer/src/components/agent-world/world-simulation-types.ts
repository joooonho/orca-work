import type {
  WorldDestination,
  WorldFloorPoint
} from '../../../../shared/agent-world-office-layout'
import type { CharacterPose } from './world-character-goals'
import type { ElevatorRide } from './world-elevator'

export type CharacterBubble = { text: string; until: number; kind: 'status' | 'talk' | 'phone' }

export type CharacterSim = {
  id: string
  floor: number
  x: number
  z: number
  heading: number
  route: WorldFloorPoint[]
  destination: WorldDestination
  restPose: CharacterPose
  restFacing: number | null
  goalKey: string
  bubble: CharacterBubble | null
  /** Boarding, riding (hidden), or stepping out of an elevator. */
  ride: ElevatorRide | null
  wanderUntil: number
  wanderPick: number
  errand: Errand | null
  /** Temporary yaw override, e.g. turning toward a visitor. */
  look: { heading: number; until: number } | null
  lastMessage: string | undefined
}

export type Errand = {
  key: string
  destination: WorldDestination
  pose: CharacterPose
  facing: number | null
  until: number
  /** Started once the character arrives (talk duration is measured on site). */
  started: boolean
  say?: string
  partnerId?: string
  reply?: string
}
