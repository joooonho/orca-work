import { useEffect, useMemo } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { dragPanOffset } from './world-drag-pan'

/** True for the inputs OrbitControls would treat as a pan: right-drag, or modified left-drag. */
function isPanPress(event: PointerEvent): boolean {
  if (event.pointerType === 'touch') {
    return false
  }
  const modified = event.ctrlKey || event.metaKey || event.shiftKey
  // Why: OrbitControls turns a modified right-drag into a rotate; keep that split.
  return event.button === 2 ? !modified : event.button === 0 && modified
}

/**
 * Replaces OrbitControls' pan (run it with enablePan={false}): drags accumulate a
 * world offset that the camera rig applies to target and camera together.
 */
export function useWorldDragPan(controls: OrbitControlsImpl | null): THREE.Vector3 {
  const camera = useThree((s) => s.camera)
  const element = useThree((s) => s.gl.domElement)
  const invalidate = useThree((s) => s.invalidate)
  const pending = useMemo(() => new THREE.Vector3(), [])
  useEffect(() => {
    if (!controls) {
      return
    }
    const right = new THREE.Vector3()
    const offset = new THREE.Vector3()
    let last: { x: number; y: number } | null = null
    const onMove = (event: PointerEvent): void => {
      if (!last || !controls.enabled) {
        return
      }
      const dx = event.clientX - last.x
      const dy = event.clientY - last.y
      last = { x: event.clientX, y: event.clientY }
      right.setFromMatrixColumn(camera.matrix, 0)
      const fovDeg = camera instanceof THREE.PerspectiveCamera ? camera.fov : 50
      dragPanOffset(
        {
          dx,
          dy,
          right,
          distance: camera.position.distanceTo(controls.target),
          fovDeg,
          viewportHeight: element.clientHeight,
          panSpeed: controls.panSpeed
        },
        offset
      )
      pending.add(offset)
      // Why: frames are capped on demand; draw the next one now instead of on the 30fps tick.
      invalidate()
    }
    const onUp = (): void => {
      last = null
      element.ownerDocument.removeEventListener('pointermove', onMove)
      element.ownerDocument.removeEventListener('pointerup', onUp)
      element.ownerDocument.removeEventListener('pointercancel', onUp)
    }
    const onDown = (event: PointerEvent): void => {
      if (!controls.enabled || !isPanPress(event) || last) {
        return
      }
      last = { x: event.clientX, y: event.clientY }
      element.ownerDocument.addEventListener('pointermove', onMove)
      element.ownerDocument.addEventListener('pointerup', onUp)
      element.ownerDocument.addEventListener('pointercancel', onUp)
    }
    element.addEventListener('pointerdown', onDown)
    return () => {
      element.removeEventListener('pointerdown', onDown)
      onUp()
      pending.set(0, 0, 0)
    }
  }, [controls, camera, element, pending, invalidate])
  return pending
}
