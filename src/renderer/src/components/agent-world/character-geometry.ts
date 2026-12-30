import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { roundedBoxGeometry, sharedGeometry } from './world-static-batch'

/**
 * Character parts baked per bone: every static piece that moves with one joint (shirt,
 * collar, buttons, hair, glasses...) is merged into one vertex-coloured geometry, so a
 * worker costs one draw call per bone however detailed it is. Geometries are cached
 * scene-wide by a look key, so characters with the same look share buffers.
 */

type Vec3 = [number, number, number]

export type Part = {
  /** Rounded box [w, h, d, radius] or another shared geometry. */
  box?: [number, number, number, number]
  geometry?: THREE.BufferGeometry
  color: string
  at?: Vec3
  rot?: Vec3
  scale?: Vec3
  /** Bottom width as a fraction of the top width (rounded boxes only). */
  taper?: number
}

const color = new THREE.Color()
const matrix = new THREE.Matrix4()
const quat = new THREE.Quaternion()
const euler = new THREE.Euler()
const pos = new THREE.Vector3()
const scl = new THREE.Vector3()

function taperX(g: THREE.BufferGeometry, bottomRatio: number): void {
  g.computeBoundingBox()
  const box = g.boundingBox as THREE.Box3
  const height = box.max.y - box.min.y
  const p = g.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < p.count; i++) {
    const f = (p.getY(i) - box.min.y) / height
    p.setX(i, p.getX(i) * (bottomRatio + (1 - bottomRatio) * f))
  }
  p.needsUpdate = true
}

/**
 * Rounded box with a triangle budget by corner size: the default rounded box is ~1,000
 * triangles, which across ~30 parts doubled a worker's cost. Tiny trims are plain boxes.
 */
function partBox([w, h, d, r]: [number, number, number, number]): THREE.BufferGeometry {
  if (r < 0.01) {
    return unitBox()
  }
  return r >= 0.04 ? roundedBoxGeometry(w, h, d, r, 3, 4) : roundedBoxGeometry(w, h, d, r, 2, 2)
}

function bake(part: Part): THREE.BufferGeometry {
  const sharp = part.box !== undefined && part.box[3] < 0.01
  const source = part.box ? partBox(part.box) : (part.geometry as THREE.BufferGeometry)
  const g = source.index ? source.toNonIndexed() : source.clone()
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'normal') {
      g.deleteAttribute(name)
    }
  }
  g.clearGroups()
  if (part.taper !== undefined) {
    taperX(g, part.taper)
  }
  euler.set(...(part.rot ?? [0, 0, 0]))
  quat.setFromEuler(euler)
  const size = sharp && part.box ? part.box.slice(0, 3) : (part.scale ?? [1, 1, 1])
  matrix.compose(pos.set(...(part.at ?? [0, 0, 0])), quat, scl.set(size[0], size[1], size[2]))
  g.applyMatrix4(matrix)
  // Why: Color.set converts the sRGB hex into the linear working space vertex colours use.
  color.set(part.color)
  const n = g.attributes.position.count
  const rgb = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    rgb[i * 3] = color.r
    rgb[i * 3 + 1] = color.g
    rgb[i * 3 + 2] = color.b
  }
  g.setAttribute('color', new THREE.BufferAttribute(rgb, 3))
  return g
}

/** Merged, vertex-coloured geometry for `key`, built once from `parts`. */
export function bakedGeometry(key: string, parts: () => Part[]): THREE.BufferGeometry {
  return sharedGeometry(`baked:${key}`, () => {
    const pieces = parts().map(bake)
    const merged = mergeGeometries(pieces) ?? new THREE.BufferGeometry()
    for (const piece of pieces) {
      piece.dispose()
    }
    merged.computeBoundingSphere()
    return merged
  })
}

/** A sharp box part (trims too small to need rounded corners). */
export function boxPart(
  color: string,
  at: [number, number, number],
  size: [number, number, number],
  rot?: [number, number, number]
): Part {
  return { geometry: unitBox(), color, at, scale: size, rot }
}

export const unitBox = (): THREE.BufferGeometry =>
  sharedGeometry('char-unit-box', () => new THREE.BoxGeometry(1, 1, 1))
export const unitSphere = (): THREE.BufferGeometry =>
  sharedGeometry('char-unit-sphere', () => new THREE.SphereGeometry(1, 10, 8))
export const curlBall = (): THREE.BufferGeometry =>
  sharedGeometry('char-curl', () => new THREE.IcosahedronGeometry(1, 0))
/** Half ring, opening down (∩); rotate by π for a smile. */
export const mouthArc = (): THREE.BufferGeometry =>
  sharedGeometry('char-mouth-arc', () => new THREE.TorusGeometry(1, 0.2, 4, 10, Math.PI))
export const neckGeometry = (): THREE.BufferGeometry =>
  sharedGeometry('char-neck', () => new THREE.CylinderGeometry(1, 1, 1, 10))

let bodyShared: THREE.MeshStandardMaterial | null = null
let featureShared: THREE.MeshBasicMaterial | null = null
let standInShared: THREE.MeshLambertMaterial | null = null

/** Every baked body part shares this one material (colour comes from the vertices). */
export function bodyMaterial(): THREE.MeshStandardMaterial {
  bodyShared ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 })
  return bodyShared
}

/** Unlit eyes, brows and mouth: they must read at a distance in any light. */
export function featureMaterial(): THREE.MeshBasicMaterial {
  featureShared ??= new THREE.MeshBasicMaterial({ vertexColors: true })
  return featureShared
}

/** Far stand-ins: cheaper Lambert shading, shared by all of them. */
export function standInMaterial(): THREE.MeshLambertMaterial {
  standInShared ??= new THREE.MeshLambertMaterial({ vertexColors: true })
  return standInShared
}
