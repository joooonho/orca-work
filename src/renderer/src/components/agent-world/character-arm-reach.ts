/**
 * Two-bone arm reach in the body's side (y/z) plane. Angles follow the rig: a negative
 * x-rotation swings a limb forward (+z); the elbow only folds forward.
 */

export type ArmReach = { shoulder: number; elbow: number }

const EPS = 1e-4

/** Shoulder pitch and elbow flex that put the hand `dy` up and `dz` ahead of the shoulder. */
export function armReach(dy: number, dz: number, upper: number, fore: number): ArmReach {
  const raw = Math.hypot(dy, dz)
  const d = Math.min(upper + fore - EPS, Math.max(Math.abs(upper - fore) + EPS, raw))
  // Angle of the target measured from straight down, + toward the front.
  const toTarget = Math.atan2(dz, -dy)
  const atShoulder = Math.acos(clampUnit((upper * upper + d * d - fore * fore) / (2 * upper * d)))
  const atElbow = Math.acos(clampUnit((upper * upper + fore * fore - d * d) / (2 * upper * fore)))
  // Why: the elbow sits below the shoulder→hand line, so the upper arm hangs back by atShoulder.
  return { shoulder: -(toTarget - atShoulder), elbow: -(Math.PI - atElbow) }
}

/** Hand position (dy, dz from the shoulder) for given joint angles; the inverse of armReach. */
export function armHand(
  shoulder: number,
  elbow: number,
  upper: number,
  fore: number
): { dy: number; dz: number } {
  const a = -shoulder
  const b = a - elbow
  return {
    dy: -Math.cos(a) * upper - Math.cos(b) * fore,
    dz: Math.sin(a) * upper + Math.sin(b) * fore
  }
}

/**
 * A body-space target (y up from the floor, z ahead) seen from a shoulder on a torso that
 * pivots at the hips and leans by `lean` (+ = back, as the rig authors it).
 */
export function shoulderRelative(
  hipY: number,
  shoulderY: number,
  lean: number,
  targetY: number,
  targetZ: number
): { dy: number; dz: number } {
  // Torso rotation.x is -lean; shoulder sits shoulderY up that tilted axis.
  const r = -lean
  const worldDy = targetY - (hipY + shoulderY * Math.cos(r))
  const worldDz = targetZ - shoulderY * Math.sin(r)
  return {
    dy: worldDy * Math.cos(r) + worldDz * Math.sin(r),
    dz: -worldDy * Math.sin(r) + worldDz * Math.cos(r)
  }
}

function clampUnit(v: number): number {
  return Math.min(1, Math.max(-1, v))
}
