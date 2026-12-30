import type { WorldSimulation } from './world-simulation'

/**
 * Visual echo of a command from the user: a small "you" marker floats beside
 * the target with the instruction, and the target turns to it and nods.
 */

export const INSTRUCTION_SECONDS = 7
/** Marker offset from the target, in the target's floor frame. */
export const YOU_MARKER_OFFSET = { x: 1.1, y: 2.1, z: 0.9 }

export type ActiveInstruction = { paneKey: string; text: string; at: number; until: number }

export class InstructionFeed {
  private active: ActiveInstruction | null = null

  /** Show `text` from the user at `paneKey` and make that character react. */
  show(sim: WorldSimulation, paneKey: string, text: string, now: number): void {
    this.active = { paneKey, text, at: now, until: now + INSTRUCTION_SECONDS }
    // Why: an order is new activity, so a resting agent heads back to its desk.
    sim.rest.noteActivity(paneKey)
    const target = sim.get(paneKey)
    if (!target) {
      return
    }
    // Why: face the marker so the reaction reads as answering the user.
    target.look = {
      heading: Math.atan2(YOU_MARKER_OFFSET.x, YOU_MARKER_OFFSET.z),
      until: now + INSTRUCTION_SECONDS
    }
    target.bubble = { text: '👍', until: now + INSTRUCTION_SECONDS, kind: 'talk' }
  }

  current(now: number): ActiveInstruction | null {
    if (this.active && now > this.active.until) {
      this.active = null
    }
    return this.active
  }
}
