import type { WorldResident } from '../../../../shared/agent-world-model'
import type { CharacterSim } from './world-simulation-types'

/**
 * Phone calls for 1:1 messages that a desk visit can't carry: the sender is
 * busy, or the message answers one the recipient sent shortly before. The
 * caller stays put holding a phone, the recipient's desk phone rings, they pick
 * up, show the reply and hang up. A call is never dropped: it waits for a free
 * line, and a callee who stays busy answers in place after MAX_RING_SECONDS.
 */

export const RING_SECONDS = 2.4
export const MAX_RING_SECONDS = 16
export const CALL_TALK_SECONDS = 6
/** B → A within this long after A → B counts as a reply. */
export const REPLY_WINDOW_SECONDS = 180
/** Bound for pathological bursts; the oldest queued call is played first, never discarded. */
const MAX_QUEUED_CALLS = 40
/** Desk phone spot in the DeskStation's local frame (right of the keyboard). */
export const DESK_PHONE_OFFSET = { x: 0.52, y: 0.76, z: 0.74 }

export type PhoneCall = {
  id: number
  from: string
  to: string
  text: string
  reply: string
  placedAt: number
  ringAt: number | null
  answerAt: number | null
}

export type RingingPhone = { id: number; floor: number; x: number; y: number; z: number }

export function deskPhoneSpot(resident: WorldResident): { x: number; z: number } {
  const { seat, facing } = resident.desk
  // Why: furniture rotates local axes by `facing` around y: +z → (sin, cos), +x → (cos, -sin).
  return {
    x: seat.x + Math.cos(facing) * DESK_PHONE_OFFSET.x + Math.sin(facing) * DESK_PHONE_OFFSET.z,
    z: seat.z - Math.sin(facing) * DESK_PHONE_OFFSET.x + Math.cos(facing) * DESK_PHONE_OFFSET.z
  }
}

function lineBusy(calls: readonly PhoneCall[], id: string): boolean {
  return calls.some((c) => c.ringAt !== null && (c.from === id || c.to === id))
}

export class PhoneLines {
  calls: PhoneCall[] = []
  private lastSent = new Map<string, number>()
  private nextId = 1

  /** Records A → B and reports whether it answers a recent B → A. */
  noteMessage(from: string, to: string, now: number): boolean {
    const answered = this.lastSent.get(`${to}>${from}`)
    this.lastSent.set(`${from}>${to}`, now)
    if (this.lastSent.size > 500) {
      for (const [key, at] of this.lastSent) {
        if (now - at > REPLY_WINDOW_SECONDS) {
          this.lastSent.delete(key)
        }
      }
    }
    return answered !== undefined && now - answered <= REPLY_WINDOW_SECONDS
  }

  place(from: string, to: string, text: string, reply: string, now: number): PhoneCall {
    const call = {
      id: this.nextId++,
      from,
      to,
      text,
      reply,
      placedAt: now,
      ringAt: null,
      answerAt: null
    }
    if (this.calls.length >= MAX_QUEUED_CALLS) {
      // Why: rather than dropping the newest, connect the oldest waiting call right away.
      const oldest = this.calls.find((c) => c.ringAt === null)
      if (oldest) {
        oldest.ringAt = now - RING_SECONDS
      }
    }
    this.calls.push(call)
    return call
  }

  /** Advance every call; `free` says whether a character can walk to its desk phone now. */
  update(
    now: number,
    characters: ReadonlyMap<string, CharacterSim>,
    free: (sim: CharacterSim) => boolean
  ): void {
    const live: PhoneCall[] = []
    for (const call of this.calls) {
      const caller = characters.get(call.from)
      const callee = characters.get(call.to)
      if (!caller || !callee) {
        continue
      }
      if (
        call.ringAt === null &&
        !lineBusy(this.calls, call.from) &&
        !lineBusy(this.calls, call.to)
      ) {
        call.ringAt = now
        caller.bubble = { text: `📞 ${call.text}`, until: Infinity, kind: 'phone' }
      }
      if (call.ringAt !== null && call.answerAt === null) {
        const rang = now - call.ringAt
        if (rang >= RING_SECONDS && (free(callee) || rang >= MAX_RING_SECONDS)) {
          call.answerAt = now
          callee.bubble = { text: call.reply, until: now + CALL_TALK_SECONDS, kind: 'phone' }
          caller.bubble = { text: `📞 ${call.text}`, until: now + CALL_TALK_SECONDS, kind: 'phone' }
        }
      }
      if (call.answerAt !== null && now > call.answerAt + CALL_TALK_SECONDS) {
        continue
      }
      live.push(call)
    }
    this.calls = live
  }

  /** Phone at the ear: the caller from the first ring, the callee once they pick up. */
  onPhone(id: string): boolean {
    return this.calls.some(
      (c) => (c.from === id && c.ringAt !== null) || (c.to === id && c.answerAt !== null)
    )
  }

  ringing(): PhoneCall[] {
    return this.calls.filter((c) => c.ringAt !== null && c.answerAt === null)
  }

  ringingPhones(residents: ReadonlyMap<string, WorldResident>): RingingPhone[] {
    return this.ringing().flatMap((call) => {
      const resident = residents.get(call.to)
      return resident
        ? [
            {
              id: call.id,
              floor: resident.floor,
              y: DESK_PHONE_OFFSET.y,
              ...deskPhoneSpot(resident)
            }
          ]
        : []
    })
  }
}
