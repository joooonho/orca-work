import { planRoute, type MeetingRoomPlan } from '../../../../shared/agent-world-office-layout'
import { boardroomFloor } from '../../../../shared/agent-world-boardroom'
import type { WorldResident } from '../../../../shared/agent-world-model'
import {
  hashString,
  RELAX_SPOTS,
  residentGoal,
  type CharacterGoal,
  type CharacterPose
} from './world-character-goals'

export type { CharacterPose } from './world-character-goals'
export type { CharacterBubble, CharacterSim } from './world-simulation-types'
import type { CharacterSim } from './world-simulation-types'
import { conversationErrand, meetingErrand, roomPostErrand } from './world-errands'
import { PhoneLines, type RingingPhone } from './world-phone-calls'
import { RestTracker } from './world-idle-grace'
import {
  doorFront,
  doorOpenness,
  elevatorDoorFor,
  planRide,
  pruneDoorEvents,
  STEP_OUT_SECONDS,
  withElevatorDoors,
  type DoorEvent
} from './world-elevator'

/** Shared clock (seconds) for sync, update, and rendering checks. */
export function worldNow(): number {
  return performance.now() / 1000
}

const WALK_SPEED = 1.5
const BUBBLE_SECONDS = 9
/** Facing into the core (west) while waiting at the elevator doors. */
const FACE_DOORS = -Math.PI / 2

export class WorldSimulation {
  private readonly characters = new Map<string, CharacterSim>()
  private residents = new Map<string, WorldResident>()
  private relaxSlots = new Map<string, number>()
  private doorEvents: DoorEvent[] = []
  private readonly phones = new PhoneLines()
  /** Grace-period stages for finished agents (world-idle-grace.ts). */
  readonly rest = new RestTracker()

  get(id: string): CharacterSim | undefined {
    return this.characters.get(id)
  }

  ids(): string[] {
    return [...this.characters.keys()]
  }

  /** Floor holding the boardroom (the top floor); its pantry corner is off limits. */
  topFloor: number | null = null

  sync(residents: readonly WorldResident[], now: number, floorCount?: number): void {
    this.topFloor = floorCount ? boardroomFloor(floorCount) : null
    this.residents = new Map(residents.map((r) => [r.paneKey, r]))
    for (const id of this.characters.keys()) {
      if (!this.residents.has(id)) {
        this.characters.delete(id)
      }
    }
    const relaxing = residents.filter(
      (r) => r.card.dotState === 'done' && this.rest.stageOf(r.paneKey) === 'lounge'
    )
    this.relaxSlots = new Map(relaxing.map((r, i) => [r.paneKey, i % RELAX_SPOTS.length]))
    for (const resident of residents) {
      let sim = this.characters.get(resident.paneKey)
      if (!sim) {
        const goal = this.goalFor(resident)
        sim = {
          id: resident.paneKey,
          floor: goal.destination.floor,
          x: goal.destination.point.x,
          z: goal.destination.point.z,
          heading: goal.facing ?? 0,
          route: [],
          destination: goal.destination,
          restPose: goal.pose,
          restFacing: goal.facing,
          goalKey: goal.key,
          bubble: null,
          ride: null,
          wanderUntil: now + 8 + (hashString(resident.paneKey) % 12),
          wanderPick: hashString(resident.paneKey),
          errand: null,
          look: null,
          // Why: seed with the current message so opening the view doesn't fire every bubble at once.
          lastMessage: resident.card.lastAgentMessage
        }
        this.characters.set(resident.paneKey, sim)
      }
      const message = resident.card.lastAgentMessage
      if (message && message !== sim.lastMessage) {
        sim.bubble = { text: message, until: now + BUBBLE_SECONDS, kind: 'status' }
      }
      sim.lastMessage = message
    }
  }

  /**
   * Sender walks to the receiver's desk, says `text`, receiver answers. A busy
   * sender, a reply to a recent message, or `call` turns it into a phone call.
   */
  startConversation(
    fromId: string,
    toId: string,
    text: string,
    reply: string,
    now: number,
    call = false
  ): boolean {
    const from = this.characters.get(fromId)
    const to = this.characters.get(toId)
    const receiver = this.residents.get(toId)
    if (!from || !to || !receiver || fromId === toId) {
      return false
    }
    this.rest.noteActivity(fromId)
    this.rest.noteActivity(toId)
    const isReply = this.phones.noteMessage(fromId, toId, now)
    // Why: a busy sender keeps its errand and phones instead of the event being dropped.
    if (call || isReply || from.errand || this.phones.onPhone(fromId)) {
      this.phones.place(fromId, toId, text, reply, now)
      return true
    }
    from.errand = conversationErrand(to, receiver, toId, text, reply, now)
    return true
  }

  onPhone(sim: CharacterSim): boolean {
    return this.phones.onPhone(sim.id)
  }

  /** Desk phones currently ringing, at their callee's desk. */
  ringingPhones(): RingingPhone[] {
    return this.phones.ringingPhones(this.residents)
  }

  /** Gather characters in a room: on `floor`, or else on their first member's floor. */
  startMeeting(
    ids: readonly string[],
    room: MeetingRoomPlan,
    floor: number | null,
    topic: string,
    now: number
  ): void {
    const first = this.residents.get(ids[0] ?? '')
    if (!first) {
      return
    }
    ids.forEach((id, i) => {
      this.rest.noteActivity(id)
      const sim = this.characters.get(id)
      const errand = meetingErrand(floor ?? first.floor, room, i, topic, now)
      if (sim && !sim.errand && errand) {
        sim.errand = errand
      }
    })
  }

  /** The PM walks to the messenger kiosk and posts (a work-room send). */
  startRoomPost(id: string, text: string, now: number): boolean {
    this.rest.noteActivity(id)
    const sim = this.characters.get(id)
    const resident = this.residents.get(id)
    if (!sim || !resident || sim.errand) {
      return false
    }
    sim.errand = roomPostErrand(resident.floor, text, now)
    return true
  }

  private goalFor(resident: WorldResident, sim?: CharacterSim): CharacterGoal {
    return residentGoal(
      resident,
      this.relaxSlots.get(resident.paneKey) ?? 0,
      sim?.wanderPick ?? hashString(resident.paneKey),
      this.topFloor,
      this.rest.stageOf(resident.paneKey)
    )
  }

  update(dt: number, now: number): void {
    this.doorEvents = pruneDoorEvents(this.doorEvents, now)
    this.phones.update(
      now,
      this.characters,
      (sim) => !sim.errand && !sim.ride && sim.route.length === 0
    )
    for (const sim of this.characters.values()) {
      const resident = this.residents.get(sim.id)
      if (!resident) {
        continue
      }
      if (resident.card.dotState === 'idle' && now > sim.wanderUntil && !sim.errand) {
        sim.wanderPick = hashString(`${sim.id}:${now}`)
        sim.wanderUntil = now + 14 + (sim.wanderPick % 12)
      }
      const goal: CharacterGoal = sim.errand
        ? {
            key: sim.errand.key,
            destination: sim.errand.destination,
            pose: sim.errand.pose,
            facing: sim.errand.facing
          }
        : this.goalFor(resident, sim)
      if (goal.key !== sim.goalKey) {
        sim.route = withElevatorDoors(
          planRoute(sim.destination, goal.destination),
          elevatorDoorFor(sim.id)
        )
        sim.destination = goal.destination
        sim.goalKey = goal.key
        sim.restPose = goal.pose
        sim.restFacing = goal.facing
      }
      this.advance(sim, dt, now)
      this.tickErrand(sim, now)
      if (sim.bubble && now > sim.bubble.until) {
        sim.bubble = null
      }
    }
  }

  /** Board, ride, and step out; true while the elevator still owns the character. */
  private ride(sim: CharacterSim, now: number): boolean {
    const ride = sim.ride
    if (!ride) {
      return false
    }
    if (now < ride.arriveAt) {
      return true
    }
    if (sim.floor !== ride.toFloor) {
      const front = doorFront(ride.door)
      sim.floor = ride.toFloor
      sim.x = front.x
      sim.z = front.z
      sim.heading = -FACE_DOORS
      this.doorEvents.push({ floor: ride.toFloor, door: ride.door, at: now, kind: 'arrive' })
    }
    if (now < ride.arriveAt + STEP_OUT_SECONDS) {
      return true
    }
    sim.ride = null
    return false
  }

  private advance(sim: CharacterSim, dt: number, now: number): void {
    if (this.ride(sim, now)) {
      return
    }
    let budget = WALK_SPEED * dt
    while (budget > 0 && sim.route.length > 0) {
      const next = sim.route[0]
      if (next.floor !== sim.floor) {
        // Why: the route already ends this floor at the doors, so the rider is standing there.
        const door = elevatorDoorFor(sim.id)
        sim.route.shift()
        sim.ride = planRide(door, sim.floor, next.floor, now)
        sim.heading = FACE_DOORS
        this.doorEvents.push({ floor: sim.floor, door, at: now, kind: 'board' })
        return
      }
      const dx = next.x - sim.x
      const dz = next.z - sim.z
      const dist = Math.hypot(dx, dz)
      if (dist <= budget) {
        sim.x = next.x
        sim.z = next.z
        sim.route.shift()
        budget -= dist
      } else {
        sim.x += (dx / dist) * budget
        sim.z += (dz / dist) * budget
        budget = 0
      }
      if (dist > 0.001) {
        sim.heading = Math.atan2(dx, dz)
      }
    }
    if (sim.route.length > 0) {
      return
    }
    if (sim.look && now < sim.look.until) {
      sim.heading = sim.look.heading
    } else if (sim.restFacing !== null) {
      sim.heading = sim.restFacing
    }
  }

  private tickErrand(sim: CharacterSim, now: number): void {
    const errand = sim.errand
    if (!errand || sim.route.length > 0 || sim.ride) {
      return
    }
    if (!errand.started) {
      errand.started = true
      errand.until = now + errand.until
      if (errand.say) {
        sim.bubble = { text: errand.say, until: errand.until, kind: 'talk' }
      }
      const partner = errand.partnerId ? this.characters.get(errand.partnerId) : undefined
      if (partner && errand.reply) {
        partner.look = {
          heading: Math.atan2(sim.x - partner.x, sim.z - partner.z),
          until: errand.until
        }
        partner.bubble = { text: errand.reply, until: errand.until, kind: 'talk' }
      }
      return
    }
    if (now > errand.until) {
      sim.errand = null
    }
  }

  /** Pose for rendering: walking overrides the resting pose. */
  poseOf(sim: CharacterSim): CharacterPose {
    return sim.route.length > 0 ? 'walk' : sim.restPose
  }

  isHidden(sim: CharacterSim, now: number): boolean {
    return sim.ride !== null && now >= sim.ride.hideAt && now < sim.ride.arriveAt
  }

  /** 0..1 how far a floor's elevator door is open (drives the door leaves). */
  doorOpenness(floor: number, door: number, now: number): number {
    return doorOpenness(this.doorEvents, floor, door, now)
  }
}
