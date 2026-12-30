import { useLayoutEffect, useRef } from 'react'
import * as THREE from 'three'

export type DecorBox = { p: [number, number, number]; s: [number, number, number]; c: string }

const noRaycast = (): void => {}

/**
 * Why: scenery must never capture clicks meant for floors or agents, so every
 * mesh under this group opts out of raycasting.
 */
export function NonInteractive({ children }: { children: React.ReactNode }): React.JSX.Element {
  const ref = useRef<THREE.Group>(null)
  useLayoutEffect(() => {
    ref.current?.traverse((o) => {
      o.raycast = noRaycast
    })
  })
  return <group ref={ref}>{children}</group>
}

/** Many flat-shaded boxes in one draw call (one instance per box, colour per instance). */
export function InstancedBoxes({
  boxes,
  roughness = 0.85,
  shadow = false
}: {
  boxes: readonly DecorBox[]
  roughness?: number
  shadow?: boolean
}): React.JSX.Element {
  const ref = useRef<THREE.InstancedMesh>(null)
  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) {
      return
    }
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const color = new THREE.Color()
    boxes.forEach((b, i) => {
      m.compose(new THREE.Vector3(...b.p), q, new THREE.Vector3(...b.s))
      mesh.setMatrixAt(i, m)
      mesh.setColorAt(i, color.set(b.c))
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true
    }
    mesh.computeBoundingSphere()
  }, [boxes])
  return (
    <instancedMesh
      key={boxes.length}
      ref={ref}
      args={[undefined, undefined, Math.max(boxes.length, 1)]}
      castShadow={shadow}
      receiveShadow
      raycast={noRaycast}
    >
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial roughness={roughness} flatShading />
    </instancedMesh>
  )
}
