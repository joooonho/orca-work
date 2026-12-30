import type * as THREE from 'three'
import type { CharacterPose } from './world-character-goals'
import type { BodyDims } from './character-traits'
import { blinkOpenness, breathOffset } from './character-face'
import { poseTarget, type Mood } from './character-poses'

/** Joint handles the character mesh exposes to the per-frame animator. */
export type CharacterRig = {
  hips: THREE.Group
  torso: THREE.Group
  head: THREE.Group
  thighL: THREE.Group
  thighR: THREE.Group
  shinL: THREE.Group
  shinR: THREE.Group
  /** Upper arms (shoulder joints). */
  armL: THREE.Group
  armR: THREE.Group
  /** Forearms (elbow joints); rotation order YXZ so the twist turns the folded forearm. */
  foreL: THREE.Group
  foreR: THREE.Group
  /** Both eyes; scaled on y to blink. */
  eyes: THREE.Object3D
  cup: THREE.Object3D
  phone: THREE.Object3D
}

export const RIG_KEYS: readonly (keyof CharacterRig)[] = [
  'hips',
  'torso',
  'head',
  'thighL',
  'thighR',
  'shinL',
  'shinR',
  'armL',
  'armR',
  'foreL',
  'foreR',
  'eyes',
  'cup',
  'phone'
]

export type RigFrame = {
  pose: CharacterPose
  /** Clock seconds. */
  time: number
  /** Per-character offset so neighbours do not move in lockstep. */
  phase: number
  mood: Mood
  dt: number
  /** Handset at the ear; overrides the right arm on top of any base pose. */
  phone: boolean
  dims: BodyDims
}

function lerp(current: number, target: number, k: number): number {
  return current + (target - current) * k
}

/**
 * Procedural pose animation. Angles follow three.js conventions: a negative
 * x-rotation swings a limb forward (+z), which is the way the body faces.
 */
export function animateRig(rig: CharacterRig, frame: RigFrame): void {
  const k = Math.min(1, frame.dt * 10)
  const time = frame.time + frame.phase
  const t = poseTarget(frame.pose, time, frame.mood, frame.phone, frame.dims)

  rig.hips.position.y = lerp(rig.hips.position.y, t.hipY, k)
  rig.thighL.rotation.x = lerp(rig.thighL.rotation.x, t.thigh[0], k)
  rig.thighR.rotation.x = lerp(rig.thighR.rotation.x, t.thigh[1], k)
  rig.shinL.rotation.x = lerp(rig.shinL.rotation.x, t.shin[0], k)
  rig.shinR.rotation.x = lerp(rig.shinR.rotation.x, t.shin[1], k)
  rig.armL.rotation.x = lerp(rig.armL.rotation.x, t.shoulder[0], k)
  rig.armR.rotation.x = lerp(rig.armR.rotation.x, t.shoulder[1], k)
  rig.armL.rotation.z = lerp(rig.armL.rotation.z, -t.spread[0], k)
  rig.armR.rotation.z = lerp(rig.armR.rotation.z, t.spread[1], k)
  rig.foreL.rotation.x = lerp(rig.foreL.rotation.x, t.elbow[0], k)
  rig.foreR.rotation.x = lerp(rig.foreR.rotation.x, t.elbow[1], k)
  // Why: inward is +y for the left forearm and -y for the right one.
  rig.foreL.rotation.y = lerp(rig.foreL.rotation.y, t.twist[0], k)
  rig.foreR.rotation.y = lerp(rig.foreR.rotation.y, -t.twist[1], k)
  // Why: `lean` is authored as positive = lean back; three.js +x tips the top forward.
  rig.torso.rotation.x = lerp(rig.torso.rotation.x, -t.lean, k)
  rig.torso.position.y = breathOffset(time, frame.phase)
  rig.head.rotation.y = lerp(rig.head.rotation.y, t.headTurn, k)
  rig.head.rotation.x = lerp(rig.head.rotation.x, t.headNod, k)
  rig.eyes.scale.y = blinkOpenness(frame.time, frame.phase)
  rig.cup.visible = t.cup && !frame.phone
  rig.phone.visible = frame.phone || t.handset
}
