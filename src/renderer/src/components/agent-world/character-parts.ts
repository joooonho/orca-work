import type * as THREE from 'three'
import type { WorldRole } from '../../../../shared/agent-world-model'
import type { CharacterAppearance } from './character-appearance'
import type { BodyDims } from './character-traits'
import { HEAD } from './character-head-parts'
import {
  bakedGeometry,
  boxPart as box,
  neckGeometry,
  unitSphere,
  type Part
} from './character-geometry'

const BELT = '#2a2622'
const TIE = '#9f1d2e'
const LANYARD = '#2b3a55'

function torsoParts(
  look: CharacterAppearance,
  d: BodyDims,
  role: WorldRole,
  state: string
): Part[] {
  const h = d.torsoTop - d.torsoBottom
  const midY = (d.torsoBottom + d.torsoTop) / 2
  const taper = d.waistWidth / d.shoulderWidth
  const front = d.torsoDepth / 2
  const parts: Part[] = [
    {
      box: [d.waistWidth + 0.01, 0.17, d.torsoDepth * 0.92, 0.06],
      color: look.pants,
      at: [0, 0.02, 0]
    },
    {
      box: [d.waistWidth + 0.02, 0.035, d.torsoDepth + 0.01, 0.015],
      color: BELT,
      at: [0, 0.09, 0]
    },
    { box: [d.shoulderWidth, h, d.torsoDepth, 0.075], color: look.shirt, at: [0, midY, 0], taper },
    {
      geometry: neckGeometry(),
      color: look.skin,
      at: [0, d.torsoTop + 0.015, 0],
      scale: [0.062, 0.08, 0.058]
    },
    {
      box: [0.07, 0.08, 0.02, 0.008],
      color: state,
      at: [-d.shoulderWidth * 0.22, d.torsoTop - 0.15, front + 0.004]
    }
  ]
  if (role === 'pm') {
    // Open vest and tie: the shirt (agent colour) stays visible down the middle and on the arms.
    const lean = Math.atan((d.shoulderWidth - d.waistWidth) / 2 / h)
    const panel = d.shoulderWidth * 0.32
    for (const side of [-1, 1]) {
      parts.push({
        box: [panel, h * 0.97, 0.03, 0.012],
        color: look.vest,
        at: [side * (d.shoulderWidth / 2 - panel / 2 - 0.01), midY, front + 0.008],
        rot: [0, 0, -side * lean]
      })
    }
    parts.push(
      {
        box: [d.shoulderWidth + 0.02, h * 0.97, d.torsoDepth * 0.6, 0.06],
        color: look.vest,
        at: [0, midY, -d.torsoDepth * 0.22],
        taper
      },
      {
        box: [0.045, h * 0.55, 0.015, 0.006],
        color: TIE,
        at: [0, d.torsoTop - h * 0.32, front + 0.012]
      },
      { box: [0.06, 0.05, 0.03, 0.01], color: TIE, at: [0, d.torsoTop - 0.035, front + 0.01] }
    )
  } else if (role === 'sub') {
    // Lanyard and ID badge.
    for (const side of [-1, 1]) {
      parts.push({
        box: [0.016, 0.24, 0.012, 0.004],
        color: LANYARD,
        at: [side * 0.05, d.torsoTop - 0.1, front + 0.007],
        rot: [0, 0, -side * 0.22]
      })
    }
    parts.push(
      {
        box: [0.075, 0.095, 0.012, 0.008],
        color: '#f8fafc',
        at: [0, d.torsoTop - 0.27, front + 0.01]
      },
      {
        box: [0.075, 0.022, 0.014, 0.006],
        color: '#3b82f6',
        at: [0, d.torsoTop - 0.235, front + 0.011]
      }
    )
  }
  return parts
}

export function torsoGeometry(
  look: CharacterAppearance,
  d: BodyDims,
  role: WorldRole,
  state: string
): THREE.BufferGeometry {
  const key = `torso:${look.shirt}:${look.pants}:${look.skin}:${look.vest}:${d.build}:${role}:${state}`
  return bakedGeometry(key, () => torsoParts(look, d, role, state))
}

export function upperArmGeometry(look: CharacterAppearance, d: BodyDims): THREE.BufferGeometry {
  const w = 0.11 * d.girth
  return bakedGeometry(`upper:${look.shirt}:${d.build}`, () => [
    {
      box: [w, d.upperArm + 0.05, 0.12 * d.girth, 0.05],
      color: look.shirt,
      at: [0, -d.upperArm / 2 + 0.025, 0]
    },
    // Elbow cap: fills the joint when the forearm folds.
    {
      geometry: unitSphere(),
      color: look.shirt,
      at: [0, -d.upperArm, 0],
      scale: [w * 0.47, 0.055, 0.058 * d.girth]
    }
  ])
}

/** Sleeve, wrist and a mitten hand with the thumb on the body side. */
export function forearmGeometry(
  look: CharacterAppearance,
  d: BodyDims,
  side: -1 | 1
): THREE.BufferGeometry {
  return bakedGeometry(`fore:${look.shirt}:${look.skin}:${d.build}:${side}`, () => [
    { box: [0.1 * d.girth, 0.18, 0.105 * d.girth, 0.045], color: look.shirt, at: [0, -0.085, 0] },
    { geometry: neckGeometry(), color: look.skin, at: [0, -0.19, 0], scale: [0.03, 0.05, 0.03] },
    { box: [0.075, 0.095, 0.06, 0.025], color: look.skin, at: [0, -d.forearm, 0.005] },
    {
      box: [0.028, 0.055, 0.032, 0.012],
      color: look.skin,
      at: [-side * 0.042, -d.forearm + 0.015, 0.022],
      rot: [0, 0, side * 0.35]
    }
  ])
}

export function thighGeometry(look: CharacterAppearance, d: BodyDims): THREE.BufferGeometry {
  return bakedGeometry(`thigh:${look.pants}:${d.build}`, () => [
    {
      box: [0.165 * d.girth, d.thigh + 0.05, 0.18 * d.girth, 0.06],
      color: look.pants,
      at: [0, -d.thigh / 2 + 0.015, 0]
    },
    // Knee cap: fills the joint when seated.
    {
      geometry: unitSphere(),
      color: look.pants,
      at: [0, -d.thigh, 0],
      scale: [0.078 * d.girth, 0.08, 0.085 * d.girth]
    }
  ])
}

/** Shin with a shoe whose toe cap and sole stand out from the trousers. */
export function shinGeometry(look: CharacterAppearance, d: BodyDims): THREE.BufferGeometry {
  return bakedGeometry(`shin:${look.pants}:${look.shoe.upper}:${d.build}`, () => [
    {
      box: [0.145 * d.girth, d.shin + 0.02, 0.16 * d.girth, 0.055],
      color: look.pants,
      at: [0, -d.shin / 2, 0]
    },
    { box: [0.135, 0.07, 0.25, 0.032], color: look.shoe.upper, at: [0, -(d.shin + 0.045), 0.045] },
    { box: [0.145, 0.025, 0.265, 0.01], color: look.shoe.sole, at: [0, -(d.shin + 0.0775), 0.045] }
  ])
}

/** Far-away stand-in: the new silhouette from a handful of boxes, baked into one draw call. */
export function standInGeometry(
  look: CharacterAppearance,
  d: BodyDims,
  state: string
): THREE.BufferGeometry {
  const key = `standin:${look.shirt}:${look.pants}:${look.skin}:${look.hair}:${look.hairStyle}:${d.build}:${state}`
  return bakedGeometry(key, () => {
    const hip = d.standHip
    const headBase = hip + d.headY
    const h = d.torsoTop - d.torsoBottom
    const long =
      look.hairStyle === 'long' || look.hairStyle === 'bob' || look.hairStyle === 'ponytail'
    const parts: Part[] = [
      box(look.pants, [0, hip / 2, 0], [0.3 * d.girth, hip, 0.2 * d.girth]),
      box(
        look.shirt,
        [0, hip + d.torsoBottom + h * 0.45, 0],
        [d.waistWidth + 0.2, h * 0.9, d.torsoDepth]
      ),
      box(
        look.shirt,
        [0, hip + d.torsoTop - 0.07, 0],
        [d.shoulderWidth + 0.2, 0.14, d.torsoDepth + 0.01]
      ),
      box(
        state,
        [-d.shoulderWidth * 0.22, hip + d.torsoTop - 0.15, d.torsoDepth / 2 + 0.01],
        [0.07, 0.08, 0.02]
      ),
      box(look.skin, [0, hip + d.torsoTop + 0.03, 0], [0.1, 0.08, 0.1]),
      box(look.skin, [0, headBase + HEAD.h / 2, 0], [HEAD.w, HEAD.h, HEAD.d]),
      box(look.hair, [0, headBase + 0.3, -0.01], [0.31, 0.09, 0.3])
    ]
    if (long) {
      parts.push(box(look.hair, [0, headBase + 0.15, -0.13], [0.3, 0.3, 0.06]))
    }
    return parts
  })
}
