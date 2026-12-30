import { useLayoutEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/**
 * Shared geometry/material cache plus a static batcher.
 *
 * Why: the office is built from ~1,000 tiny props, each a separate mesh with its
 * own geometry and material, which costs one draw call (plus one per shadow pass)
 * apiece. Batchable props share one unit box and one material per look, and
 * <StaticBatch> redraws each (geometry, material) group as a single InstancedMesh.
 * The original meshes stay mounted but hidden, so React keeps owning them and
 * raycasting (desk / floor clicks) still hits them exactly as before.
 */

export const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1)

/** userData a mesh sets to opt into batching (fresh object: the batcher writes to it). */
export const batchable = (): { batch: true } => ({ batch: true })
/** userData a group sets to keep its (animated) subtree out of batching. */
export const noBatch = (): { noBatch: true } => ({ noBatch: true })

export type MaterialLook = {
  color: string
  roughness?: number
  metalness?: number
  emissive?: string
  emissiveIntensity?: number
}

const materials = new Map<string, THREE.MeshStandardMaterial>()

/** One MeshStandardMaterial per distinct look, shared across the whole scene. */
export function sharedMaterial(look: MaterialLook): THREE.MeshStandardMaterial {
  const roughness = look.roughness ?? 0.7
  const metalness = look.metalness ?? 0
  const emissive = look.emissive ?? '#000000'
  const intensity = look.emissive ? (look.emissiveIntensity ?? 1) : 0
  const key = `${look.color}|${roughness}|${metalness}|${emissive}|${intensity}`
  let m = materials.get(key)
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color: look.color,
      roughness,
      metalness,
      emissive,
      emissiveIntensity: intensity
    })
    materials.set(key, m)
  }
  return m
}

const geometries = new Map<string, THREE.BufferGeometry>()

/** Memoized geometry by key (e.g. `cyl:0.28:0.3:0.05:10`), shared scene-wide. */
export function sharedGeometry(
  key: string,
  make: () => THREE.BufferGeometry
): THREE.BufferGeometry {
  let g = geometries.get(key)
  if (!g) {
    g = make()
    geometries.set(key, g)
  }
  return g
}

/** Why: module caches outlive the Canvas; free their GPU buffers when the world closes. */
export function clearSharedSceneResources(): void {
  for (const m of materials.values()) {
    m.dispose()
  }
  materials.clear()
  for (const g of geometries.values()) {
    g.dispose()
  }
  geometries.clear()
}

const EPS = 0.00001

/**
 * Same geometry drei's <RoundedBox> builds (extruded rounded rect, centred, creased
 * normals), but memoized scene-wide so identical boxes share one buffer.
 */
export function roundedBoxGeometry(
  width: number,
  height: number,
  depth: number,
  radius: number,
  smoothness = 4,
  bevelSegments = 8
): THREE.BufferGeometry {
  const key = `rbox:${width}:${height}:${depth}:${radius}:${smoothness}:${bevelSegments}`
  return sharedGeometry(key, () => {
    const r = radius - EPS
    const shape = new THREE.Shape()
    shape.absarc(EPS, EPS, EPS, -Math.PI / 2, -Math.PI, true)
    shape.absarc(EPS, height - r * 2, EPS, Math.PI, Math.PI / 2, true)
    shape.absarc(width - r * 2, height - r * 2, EPS, Math.PI / 2, 0, true)
    shape.absarc(width - r * 2, EPS, EPS, 0, -Math.PI / 2, true)
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: depth - radius * 2,
      bevelEnabled: true,
      bevelSegments,
      steps: 1,
      bevelSize: radius - EPS,
      bevelThickness: radius,
      curveSegments: smoothness
    })
    g.center()
    return toCreasedNormals(g, 0.4)
  })
}

/** Meshes this batcher hid (React may replace userData on re-render, so not stored there). */
const hiddenByBatch = new WeakSet<THREE.Object3D>()

const noRaycast = (): void => {}
const CHECK_EVERY_FRAMES = 30

const materialIds = new WeakMap<THREE.Material, number>()
let nextMaterialId = 1
/** Stable small integer per material (three's numeric id is not in its typings). */
function materialId(m: THREE.Material): number {
  let id = materialIds.get(m)
  if (id === undefined) {
    id = nextMaterialId++
    materialIds.set(m, id)
  }
  return id
}

const INV = new THREE.Matrix4()
const REL = new THREE.Matrix4()

const memberKey = (mesh: THREE.Mesh): string =>
  `${mesh.geometry.id}|${materialId(mesh.material as THREE.Material)}|${mesh.castShadow ? 1 : 0}`

function collect(root: THREE.Object3D, skip: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = []
  const walk = (o: THREE.Object3D, shown: boolean): void => {
    if (o === skip || o.userData.noBatch) {
      return
    }
    // Why: a mesh we hid ourselves still counts as shown; React-hidden ancestors do not.
    const visible = shown && (o.visible || hiddenByBatch.has(o))
    const mesh = o as THREE.Mesh
    if (mesh.isMesh && mesh.userData.batch && visible && !Array.isArray(mesh.material)) {
      out.push(mesh)
    }
    for (const c of o.children) {
      walk(c, visible)
    }
  }
  for (const c of root.children) {
    walk(c, true)
  }
  return out
}

export function StaticBatch({ children }: { children: React.ReactNode }): React.JSX.Element {
  const root = useRef<THREE.Group>(null)
  const batch = useRef<THREE.Group>(null)
  const last = useRef('')
  const hidden = useRef<THREE.Mesh[]>([])
  const frame = useRef(0)

  const rebuild = (): void => {
    const r = root.current
    const b = batch.current
    if (!r || !b) {
      return
    }
    r.updateWorldMatrix(true, true)
    const members = collect(r, b)
    // Why: this runs on every commit and every 30 frames, so the unchanged case must be
    // allocation-free: a numeric hash of ids and root-relative transforms (a moving root
    // — lifting floors, closing facades — is inherited, not a rebuild).
    const inv = INV.copy(r.matrixWorld).invert()
    let s = members.length
    for (let i = 0; i < members.length; i++) {
      const mesh = members[i]
      const rel = REL.multiplyMatrices(inv, mesh.matrixWorld).elements
      const id =
        mesh.geometry.id * 31 +
        materialId(mesh.material as THREE.Material) * 17 +
        (mesh.castShadow ? 7 : 0)
      s =
        (s * 1.000003 +
          id +
          rel[12] * 1.3 +
          rel[13] * 2.7 +
          rel[14] * 3.1 +
          rel[0] +
          rel[5] +
          rel[10]) %
        1e9
    }
    const sig = s.toFixed(4)
    if (sig === last.current) {
      return
    }
    last.current = sig
    const relative = members.map((mesh) =>
      new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld)
    )
    for (const mesh of hidden.current) {
      mesh.visible = true
      hiddenByBatch.delete(mesh)
    }
    while (b.children.length > 0) {
      const c = b.children[0] as THREE.InstancedMesh
      b.remove(c)
      c.dispose()
    }
    const groups = new Map<string, number[]>()
    members.forEach((m, i) => {
      const key = memberKey(m)
      const list = groups.get(key) ?? []
      list.push(i)
      groups.set(key, list)
    })
    for (const list of groups.values()) {
      const first = members[list[0]]
      const inst = new THREE.InstancedMesh(first.geometry, first.material, list.length)
      list.forEach((idx, k) => inst.setMatrixAt(k, relative[idx]))
      inst.instanceMatrix.needsUpdate = true
      inst.castShadow = first.castShadow
      inst.receiveShadow = true
      inst.raycast = noRaycast
      inst.computeBoundingSphere()
      b.add(inst)
    }
    hidden.current = members
    for (const mesh of hidden.current) {
      mesh.visible = false
      hiddenByBatch.add(mesh)
    }
  }

  useLayoutEffect(rebuild)
  // Why: children with their own state can change without re-rendering this component.
  useFrame(() => {
    frame.current = (frame.current + 1) % CHECK_EVERY_FRAMES
    if (frame.current === 0) {
      rebuild()
    }
  })
  useLayoutEffect(
    () => () => {
      batch.current?.children.forEach((c) => (c as THREE.InstancedMesh).dispose())
    },
    []
  )

  return (
    <group ref={root}>
      <group ref={batch} />
      {children}
    </group>
  )
}
