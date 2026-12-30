/**
 * Faces show the agent's real status (card.dotState), kept small so the name tag and
 * status marker stay the primary signal. Blinks and breathing are idle life only.
 */

export type FaceExpression = 'focused' | 'frown' | 'raised' | 'smile' | 'neutral'
export type MouthShape = 'line' | 'short' | 'smile' | 'frown'

export type FaceShape = {
  /** Brow height offset in metres (+ up). */
  browLift: number
  /** Brow roll in radians; + drops the inner ends (concentration, anger). */
  browTilt: number
  mouth: MouthShape
}

export function faceExpression(dotState: string): FaceExpression {
  switch (dotState) {
    case 'working':
      return 'focused'
    case 'blocked':
      return 'frown'
    case 'waiting':
      return 'raised'
    case 'done':
      return 'smile'
    default:
      return 'neutral'
  }
}

export const FACE_SHAPES: Record<FaceExpression, FaceShape> = {
  focused: { browLift: -0.008, browTilt: 0.16, mouth: 'line' },
  frown: { browLift: -0.01, browTilt: 0.38, mouth: 'frown' },
  raised: { browLift: 0.016, browTilt: -0.14, mouth: 'short' },
  smile: { browLift: 0.006, browTilt: 0, mouth: 'smile' },
  neutral: { browLift: 0, browTilt: 0, mouth: 'short' }
}

const BLINK_SECONDS = 0.16
const MIN_BLINK_GAP = 2.8
const BLINK_GAP_SPREAD = 2.4
const CLOSED = 0.1

/** Seconds between blinks for a character; `phase` is its per-character 0..10 offset. */
export function blinkPeriod(phase: number): number {
  const frac = (((phase * 0.618) % 1) + 1) % 1
  return MIN_BLINK_GAP + frac * BLINK_GAP_SPREAD
}

/** Eye openness (1 open, CLOSED shut) at `time`; each character blinks on its own beat. */
export function blinkOpenness(time: number, phase: number): number {
  const period = blinkPeriod(phase)
  const local = (((time + phase * 1.7) % period) + period) % period
  if (local >= BLINK_SECONDS) {
    return 1
  }
  return 1 - (1 - CLOSED) * Math.sin((Math.PI * local) / BLINK_SECONDS)
}

const BREATH_AMPLITUDE = 0.006
const BREATHS_PER_SECOND = 0.25

/** Tiny torso rise and fall, in metres. */
export function breathOffset(time: number, phase: number): number {
  return Math.sin((time + phase) * BREATHS_PER_SECOND * Math.PI * 2) * BREATH_AMPLITUDE
}
