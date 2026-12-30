import type * as THREE from 'three'
import type { CharacterAppearance } from './character-appearance'
import { FACE_SHAPES, type FaceExpression } from './character-face'
import type { HairStyle } from './character-traits'
import {
  bakedGeometry,
  boxPart as box,
  curlBall,
  mouthArc,
  unitSphere,
  type Part
} from './character-geometry'

/** Head frame: the skull box sits on the neck pivot; features sit on its flat front. */
export const HEAD = { w: 0.29, h: 0.31, d: 0.28, r: 0.07 }
export const EYE_Y = 0.165
export const FACE_Z = 0.142
const BROW = '#2b2320'
const MOUTH = '#5b2a26'
const FRAME = '#1f2937'

function hairParts(style: HairStyle, c: string): Part[] {
  const cap: Part = { box: [0.31, 0.105, 0.3, 0.05], color: c, at: [0, 0.29, -0.005] }
  const back: Part = { box: [0.3, 0.17, 0.07, 0.03], color: c, at: [0, 0.235, -0.12] }
  switch (style) {
    case 'crop':
      return [cap, back]
    case 'side-part':
      return [
        cap,
        back,
        { box: [0.18, 0.06, 0.3, 0.03], color: c, at: [0.055, 0.335, 0], rot: [0, 0, -0.12] },
        // Fringe swept to one side.
        { box: [0.17, 0.045, 0.04, 0.015], color: c, at: [-0.055, 0.25, 0.135], rot: [0, 0, 0.18] }
      ]
    case 'ponytail':
      return [
        cap,
        back,
        box('#334155', [0, 0.25, -0.168], [0.08, 0.035, 0.06]),
        { box: [0.07, 0.22, 0.07, 0.03], color: c, at: [0, 0.13, -0.19], rot: [0.18, 0, 0] }
      ]
    case 'bob':
      return [
        cap,
        { box: [0.31, 0.27, 0.075, 0.035], color: c, at: [0, 0.175, -0.115] },
        // Why: the sides start inside the cap so they read as one bob, not ear muffs.
        ...[-1, 1].map(
          (s): Part => ({ box: [0.03, 0.23, 0.26, 0.012], color: c, at: [s * 0.15, 0.175, -0.015] })
        )
      ]
    case 'curly': {
      const curls: Part[] = []
      for (const x of [-0.1, 0, 0.1]) {
        for (const z of [-0.09, 0, 0.09]) {
          curls.push({
            geometry: curlBall(),
            color: c,
            at: [x, x === 0 && z === 0 ? 0.335 : 0.322, z],
            scale: [0.06, 0.06, 0.06]
          })
        }
        curls.push({
          geometry: curlBall(),
          color: c,
          at: [x, 0.24, -0.135],
          scale: [0.06, 0.06, 0.06]
        })
      }
      for (const s of [-1, 1]) {
        for (const z of [-0.06, 0.05]) {
          curls.push({
            geometry: curlBall(),
            color: c,
            at: [s * 0.14, 0.27, z],
            scale: [0.055, 0.055, 0.055]
          })
        }
      }
      return [{ ...cap, at: [0, 0.28, -0.005] }, back, ...curls]
    }
    case 'long':
      return [
        cap,
        { box: [0.3, 0.36, 0.075, 0.035], color: c, at: [0, 0.115, -0.115] },
        ...[-1, 1].map(
          (s): Part => ({ box: [0.03, 0.3, 0.13, 0.012], color: c, at: [s * 0.15, 0.14, -0.06] })
        )
      ]
  }
}

function glassesParts(): Part[] {
  const z = FACE_Z + 0.012
  const parts: Part[] = [box(FRAME, [0, EYE_Y + 0.007, z], [0.036, 0.01, 0.01])]
  for (const s of [-1, 1]) {
    const x = s * 0.058
    parts.push(
      box(FRAME, [x, EYE_Y + 0.03, z], [0.08, 0.011, 0.01]),
      box(FRAME, [x, EYE_Y - 0.03, z], [0.08, 0.011, 0.01]),
      box(FRAME, [x - 0.04, EYE_Y, z], [0.011, 0.06, 0.01]),
      box(FRAME, [x + 0.04, EYE_Y, z], [0.011, 0.06, 0.01]),
      // Hinge back to the temple arm, which runs along the side of the head to the ear.
      box(FRAME, [s * 0.12, EYE_Y + 0.02, z - 0.012], [0.05, 0.01, 0.01]),
      box(FRAME, [s * 0.15, EYE_Y + 0.02, z - 0.09], [0.01, 0.01, 0.16])
    )
  }
  return parts
}

export function headGeometry(look: CharacterAppearance): THREE.BufferGeometry {
  const key = `head:${look.skin}:${look.hair}:${look.hairStyle}:${look.glasses ? 1 : 0}`
  return bakedGeometry(key, () => [
    { box: [HEAD.w, HEAD.h, HEAD.d, HEAD.r], color: look.skin, at: [0, HEAD.h / 2, 0] },
    ...[-1, 1].map(
      (s): Part => ({
        box: [0.03, 0.065, 0.05, 0.012],
        color: look.skin,
        at: [s * 0.147, 0.14, -0.01]
      })
    ),
    { box: [0.038, 0.05, 0.03, 0.012], color: look.skin, at: [0, 0.12, FACE_Z + 0.003] },
    ...hairParts(look.hairStyle, look.hair),
    ...(look.glasses ? glassesParts() : [])
  ])
}

/** Both eyes, centred on EYE_Y so scaling y blinks them in place. */
export function eyesGeometry(): THREE.BufferGeometry {
  return bakedGeometry('eyes', () =>
    [-1, 1].map(
      (s): Part => ({
        geometry: unitSphere(),
        color: '#1b1b1f',
        at: [s * 0.055, 0, 0],
        scale: [0.018, 0.025, 0.01]
      })
    )
  )
}

/** Brows and mouth for one expression (head frame), shared by every character. */
export function faceGeometry(expression: FaceExpression): THREE.BufferGeometry {
  return bakedGeometry(`face:${expression}`, () => {
    const shape = FACE_SHAPES[expression]
    const z = FACE_Z + 0.005
    const parts: Part[] = [-1, 1].map((s) => ({
      box: [0.055, 0.014, 0.012, 0.005] as [number, number, number, number],
      color: BROW,
      at: [s * 0.055, 0.218 + shape.browLift, z] as [number, number, number],
      rot: [0, 0, s * shape.browTilt] as [number, number, number]
    }))
    switch (shape.mouth) {
      case 'line':
        parts.push(box(MOUTH, [0, 0.072, z], [0.065, 0.011, 0.01]))
        break
      case 'short':
        parts.push(box(MOUTH, [0, 0.072, z], [0.04, 0.011, 0.01]))
        break
      case 'smile':
        parts.push({
          geometry: mouthArc(),
          color: MOUTH,
          at: [0, 0.09, z],
          rot: [0, 0, Math.PI],
          scale: [0.034, 0.024, 0.04]
        })
        break
      case 'frown':
        parts.push({
          geometry: mouthArc(),
          color: MOUTH,
          at: [0, 0.058, z],
          scale: [0.03, 0.018, 0.04]
        })
        break
    }
    return parts
  })
}
