import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { WorldLayout } from '../../../../shared/agent-world-model'
import { worldNow, type WorldSimulation } from './world-simulation'

const LINK_HEIGHT = 1.25
const MAX_LINKS = 16
const SEG_START = new THREE.Vector3()
const SEG_END = new THREE.Vector3()

/**
 * LineSegments.computeLineDistances() in place for the first `count` vertices. Why: three's
 * version swaps in a new attribute each call and never frees the old GPU buffer (a leak per frame).
 */
function writeLineDistances(
  position: THREE.BufferAttribute,
  distance: THREE.BufferAttribute,
  count: number
): void {
  let total = 0
  for (let i = 0; i + 1 < count; i += 2) {
    SEG_START.fromBufferAttribute(position, i)
    SEG_END.fromBufferAttribute(position, i + 1)
    distance.setX(i, total)
    total += SEG_START.distanceTo(SEG_END)
    distance.setX(i + 1, total)
  }
  distance.needsUpdate = true
}

/**
 * Lines from the focused agent to its parent and its sub-agents, following
 * them as they walk. Drawn only for the hovered/selected agent to keep the
 * office readable.
 */
export function WorldParentLinks({
  layout,
  sim,
  focusId,
  floorY
}: {
  layout: WorldLayout
  sim: WorldSimulation
  focusId: string | null
  floorY: (floor: number) => number | null
}): React.JSX.Element | null {
  const pairs = useMemo(() => {
    if (!focusId) {
      return []
    }
    const focus = layout.residents.find((r) => r.paneKey === focusId)
    const list: [string, string][] = []
    if (focus?.card.parentPaneKey) {
      list.push([focus.paneKey, focus.card.parentPaneKey])
    }
    for (const child of layout.residents) {
      if (child.card.parentPaneKey === focusId) {
        list.push([child.paneKey, focusId])
      }
    }
    return list
  }, [layout, focusId])

  const line = useMemo(() => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6 * MAX_LINKS), 3))
    geometry.setAttribute(
      'lineDistance',
      new THREE.BufferAttribute(new Float32Array(2 * MAX_LINKS), 1)
    )
    const material = new THREE.LineDashedMaterial({
      color: '#fbbf24',
      dashSize: 0.25,
      gapSize: 0.15,
      depthTest: false,
      transparent: true
    })
    const segments = new THREE.LineSegments(geometry, material)
    segments.renderOrder = 10
    segments.frustumCulled = false
    return segments
  }, [])
  useEffect(
    () => () => {
      line.geometry.dispose()
      ;(line.material as THREE.Material).dispose()
    },
    [line]
  )

  useFrame(() => {
    if (pairs.length === 0) {
      return
    }
    const attr = line.geometry.getAttribute('position') as THREE.BufferAttribute
    const now = worldNow()
    let count = 0
    for (let i = 0; i < Math.min(pairs.length, MAX_LINKS); i++) {
      const [a, b] = pairs[i]
      const from = sim.get(a)
      const to = sim.get(b)
      const fromY = from ? floorY(from.floor) : null
      const toY = to ? floorY(to.floor) : null
      if (!from || !to || fromY === null || toY === null) {
        continue
      }
      if (sim.isHidden(from, now) || sim.isHidden(to, now)) {
        continue
      }
      attr.setXYZ(count++, from.x, fromY + LINK_HEIGHT, from.z)
      attr.setXYZ(count++, to.x, toY + LINK_HEIGHT, to.z)
    }
    attr.needsUpdate = true
    line.geometry.setDrawRange(0, count)
    writeLineDistances(
      attr,
      line.geometry.getAttribute('lineDistance') as THREE.BufferAttribute,
      count
    )
  })

  return pairs.length > 0 ? <primitive object={line} /> : null
}
