import type { CharacterPose } from './world-character-goals'
import { restBeat } from './world-idle-grace'
import { armReach, shoulderRelative } from './character-arm-reach'
import { SIT_HIP, type BodyDims } from './character-traits'

export type Mood = 'calm' | 'blocked' | 'waiting'
type Pair = [number, number]

/**
 * Joint targets for one frame, [left, right] where paired. Arm angles: `shoulder` pitch
 * (negative = forward), `spread` swings the arm out sideways, `elbow` folds the forearm
 * forward (negative), `twist` turns the folded forearm in across the body.
 */
export type PoseTarget = {
  hipY: number
  /** + leans back, - forward. */
  lean: number
  thigh: Pair
  shin: Pair
  shoulder: Pair
  spread: Pair
  elbow: Pair
  twist: Pair
  headNod: number
  headTurn: number
  cup: boolean
  handset: boolean
}

/** Desk keyboard in the seat frame (chair at the origin, desk toward +z). */
const KEYBOARD = { y: 0.81, z: 0.5 }
/** Junior high-table keyboard, in body units for the 0.78 junior scale. */
const HIGH_TABLE = { y: 1.42, z: 0.42 }

function mix(a: number, b: number, f: number): number {
  return a + (b - a) * f
}

function relaxedArms(t: PoseTarget): void {
  t.shoulder = [0.04, 0.04]
  t.elbow = [-0.14, -0.14]
}

function reach(t: PoseTarget, dims: BodyDims, y: number, z: number, side: 0 | 1): void {
  const rel = shoulderRelative(t.hipY, dims.shoulderY, t.lean, y, z)
  const r = armReach(rel.dy, rel.dz, dims.upperArm, dims.forearm)
  t.shoulder[side] = r.shoulder
  t.elbow[side] = r.elbow
}

function typeAt(t: PoseTarget, time: number, dims: BodyDims, at: { y: number; z: number }): void {
  reach(t, dims, at.y, at.z, 0)
  reach(t, dims, at.y, at.z, 1)
  // Why: alternate hands tapping keys; small enough that the hands stay on the keyboard.
  t.elbow[0] += Math.sin(time * 18) * 0.06
  t.elbow[1] += Math.sin(time * 18 + 1.7) * 0.06
  t.spread = [-0.06, -0.06]
  t.twist = [0.32, 0.32]
}

function sitLegs(t: PoseTarget, thigh: Pair, shin: Pair, hipDrop = 0): void {
  t.hipY = SIT_HIP - hipDrop
  t.thigh = thigh
  t.shin = shin
}

/** Pose targets for a character; `phone` puts a handset at the right ear over any pose. */
export function poseTarget(
  pose: CharacterPose,
  time: number,
  mood: Mood,
  phone: boolean,
  dims: BodyDims
): PoseTarget {
  const t: PoseTarget = {
    hipY: dims.standHip,
    lean: 0,
    thigh: [0, 0],
    shin: [0, 0],
    shoulder: [0, 0],
    spread: [0.08, 0.08],
    elbow: [0, 0],
    twist: [0, 0],
    headNod: 0,
    headTurn: 0,
    cup: false,
    handset: false
  }
  relaxedArms(t)
  switch (pose) {
    case 'walk': {
      const s = Math.sin(time * 8)
      t.thigh = [s * 0.55, -s * 0.55]
      t.shin = [Math.max(0, -s) * 0.7, Math.max(0, s) * 0.7]
      t.shoulder = [-s * 0.45, s * 0.45]
      // The arm swinging forward bends more at the elbow.
      t.elbow = [-0.3 - Math.max(0, s) * 0.35, -0.3 - Math.max(0, -s) * 0.35]
      t.hipY = dims.standHip + Math.abs(Math.cos(time * 8)) * 0.04
      t.lean = -0.06
      break
    }
    case 'sit-type': {
      sitLegs(t, [-1.5, -1.5], [1.45, 1.45])
      t.lean = -0.2
      typeAt(t, time, dims, KEYBOARD)
      t.headNod = 0.1 + Math.sin(time * 0.7) * 0.04
      break
    }
    case 'stand-type': {
      t.lean = -0.08
      typeAt(t, time, dims, HIGH_TABLE)
      t.headNod = 0.2 + Math.sin(time * 0.7) * 0.04
      break
    }
    case 'sit-relax': {
      sitLegs(t, [-1.35, -1.45], [1.25, 1.4], 0.04)
      t.lean = 0.16
      // Forearms resting along the thighs.
      t.shoulder = [-0.3, -0.25]
      t.elbow = [-1.0, -1.05]
      t.twist = [0.25, 0.25]
      t.headTurn = Math.sin(time * 0.4) * 0.35
      break
    }
    case 'sit-rest': {
      // Why: just finished: seated but clearly off-task (lean back, stretch, scroll the phone).
      sitLegs(t, [-1.45, -1.5], [1.35, 1.45])
      const beat = restBeat(time)
      t.lean = beat === 'stretch' ? 0.2 : 0.24
      if (beat === 'stretch') {
        // Hands laced behind the head.
        t.shoulder = [-2.75, -2.75]
        t.spread = [0.55, 0.55]
        t.elbow = [-2.2, -2.2]
        t.twist = [0.9, 0.9]
      } else if (beat === 'phone') {
        t.shoulder = [-0.3, -0.55]
        t.elbow = [-0.9, -1.75]
        t.twist = [0.25, 0.45]
        t.headNod = 0.35
        t.handset = true
      } else {
        t.shoulder = [-0.3, -0.3]
        t.elbow = [-0.75, -0.75]
        t.twist = [0.2, 0.2]
        t.headNod = -0.08
        t.headTurn = Math.sin(time * 0.35) * 0.3
      }
      break
    }
    case 'stand-coffee': {
      const sip = Math.max(0, Math.sin(time * 0.6)) ** 6
      // Cup held at the waist, then brought to the mouth (angles solved for the regular build).
      t.shoulder = [0.04, mix(-0.15, -1.25, sip)]
      t.spread = [0.06, mix(0.06, -0.57, sip)]
      t.elbow = [-0.18, mix(-1.35, -1.6, sip)]
      t.twist = [0, mix(0.35, 0.44, sip)]
      t.headNod = -sip * 0.2
      t.headTurn = Math.sin(time * 0.3) * 0.4 * (1 - sip)
      t.cup = true
      break
    }
    case 'talk': {
      t.shoulder = [-0.3 + Math.sin(time * 3) * 0.25, -0.25 + Math.sin(time * 2.3 + 1) * 0.22]
      t.elbow = [-0.95 + Math.sin(time * 2.1) * 0.35, -1.05 + Math.sin(time * 1.7 + 2) * 0.35]
      t.twist = [0.2, 0.2]
      t.headNod = Math.sin(time * 4) * 0.06
      break
    }
    case 'stand': {
      if (mood === 'blocked') {
        // Arms folded across the chest.
        t.shoulder = [-0.42, -0.36]
        t.spread = [0.02, 0.02]
        t.elbow = [-1.75, -1.85]
        t.twist = [1.25, 1.2]
        t.headNod = 0.12
        t.headTurn = Math.sin(time * 1.5) * 0.15
      } else if (mood === 'waiting') {
        t.shoulder = [0.04, -2.85]
        t.spread = [0.08, 0.18]
        t.elbow = [-0.14, -0.35 + Math.sin(time * 4) * 0.25]
        t.headTurn = Math.sin(time * 0.9) * 0.5
      } else {
        t.headTurn = Math.sin(time * 0.5) * 0.3
      }
      break
    }
  }
  if (phone) {
    // Handset at the right ear: elbow forward at shoulder height, forearm folded back up.
    t.shoulder[1] = -1.78
    t.spread[1] = -0.43
    t.elbow[1] = -2.16
    t.twist[1] = 0.41
    t.headTurn = -0.1
  }
  return t
}
