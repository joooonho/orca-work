import { hashString } from './world-character-goals'

/**
 * Per-character traits that only vary the silhouette (build, hair, glasses, shoes).
 * They come from a hash of the paneKey, so a session keeps the same look while it lives.
 */

export type BodyBuild = 'regular' | 'tall' | 'stocky'
export type HairStyle = 'crop' | 'side-part' | 'ponytail' | 'bob' | 'curly' | 'long'

export const HAIR_STYLES: readonly HairStyle[] = [
  'crop',
  'side-part',
  'ponytail',
  'bob',
  'curly',
  'long'
]

// Why: regular twice so the office reads as mostly average builds with a few outliers.
const BUILD_ROLL: readonly BodyBuild[] = ['regular', 'tall', 'regular', 'stocky']
const SHOES: readonly { upper: string; sole: string }[] = [
  { upper: '#1f2328', sole: '#3a3f47' },
  { upper: '#4a3426', sole: '#2a1f18' },
  { upper: '#e9e5dd', sole: '#b9b2a6' },
  { upper: '#2c3442', sole: '#d8d4cc' }
]
const VEST_COLORS = ['#2b2f3a', '#3a3f4b', '#33302c']
const GLASSES_IN_TEN = 3

export type CharacterTraits = {
  build: BodyBuild
  hairStyle: HairStyle
  glasses: boolean
  shoe: { upper: string; sole: string }
  /** PM vest colour (only drawn for the PM role). */
  vest: string
}

export function characterTraits(paneKey: string): CharacterTraits {
  // Why: a second hash keeps these independent of the colour picks made from the plain hash.
  const hash = hashString(`${paneKey}#traits`)
  return {
    build: BUILD_ROLL[hash % BUILD_ROLL.length],
    hairStyle: HAIR_STYLES[(hash >>> 4) % HAIR_STYLES.length],
    glasses: (hash >>> 9) % 10 < GLASSES_IN_TEN,
    shoe: SHOES[(hash >>> 14) % SHOES.length],
    vest: VEST_COLORS[(hash >>> 18) % VEST_COLORS.length]
  }
}

/** Seated hip-joint height: the chair seat, the same for every build. */
export const SIT_HIP = 0.56
export const FOOT_HEIGHT = 0.09
const BASE_THIGH = 0.44
const BASE_SHIN = 0.37
const TORSO_BOTTOM = 0.06
const BASE_TORSO = 0.5
/** Head box height plus the hair cap above it. */
export const HEAD_HEIGHT = 0.31
const HAIR_CAP = 0.03

const BUILDS: Record<BodyBuild, { leg: number; torso: number; shoulder: number; girth: number }> = {
  regular: { leg: 1, torso: 1, shoulder: 1, girth: 1 },
  tall: { leg: 1.06, torso: 1.04, shoulder: 0.96, girth: 0.95 },
  stocky: { leg: 0.95, torso: 0.97, shoulder: 1.1, girth: 1.1 }
}

/** Joint offsets and part sizes for one build, in body units (before the junior scale). */
export type BodyDims = {
  build: BodyBuild
  girth: number
  thigh: number
  shin: number
  /** Hip-joint height when standing (feet on the floor). */
  standHip: number
  /** Torso frame (origin at the hip joint): bottom and top of the shirt. */
  torsoBottom: number
  torsoTop: number
  /** Torso width at the shoulder line and at the waist. */
  shoulderWidth: number
  waistWidth: number
  torsoDepth: number
  /** Shoulder joint, torso frame. */
  shoulderX: number
  shoulderY: number
  /** Head pivot (top of the neck), torso frame. */
  headY: number
  hipX: number
  upperArm: number
  /** Elbow to the centre of the hand. */
  forearm: number
  /** Top of the hair when standing straight. */
  standingHeight: number
}

export function bodyDims(build: BodyBuild): BodyDims {
  const b = BUILDS[build]
  const thigh = BASE_THIGH * b.leg
  const shin = BASE_SHIN * b.leg
  const standHip = thigh + shin + FOOT_HEIGHT
  const torsoTop = TORSO_BOTTOM + BASE_TORSO * b.torso
  const shoulderWidth = 0.46 * b.shoulder
  const headY = torsoTop + 0.045
  return {
    build,
    girth: b.girth,
    thigh,
    shin,
    standHip,
    torsoBottom: TORSO_BOTTOM,
    torsoTop,
    shoulderWidth,
    waistWidth: 0.34 * b.girth,
    torsoDepth: 0.25 * b.girth,
    shoulderX: shoulderWidth / 2 + 0.045,
    shoulderY: torsoTop - 0.06,
    headY,
    hipX: 0.095 * b.girth,
    upperArm: 0.26,
    forearm: 0.245,
    standingHeight: standHip + headY + HEAD_HEIGHT + HAIR_CAP
  }
}
