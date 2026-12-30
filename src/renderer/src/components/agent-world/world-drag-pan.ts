import * as THREE from 'three'

const step = new THREE.Vector3()

export type DragPanInput = {
  /** Pointer travel since the last move, in CSS px (right / down positive). */
  dx: number
  dy: number
  /** Camera's world-space right axis (camera matrix column 0). */
  right: THREE.Vector3
  /** Camera-to-target distance. */
  distance: number
  /** Vertical field of view in degrees. */
  fovDeg: number
  /** Canvas height in CSS px. */
  viewportHeight: number
  panSpeed: number
}

/**
 * World offset to add to both orbit target and camera for one drag step. Sideways
 * drags slide along the camera's ground-projected right axis; vertical drags move
 * along world Y only, so height changes without drifting forward or changing the
 * angle. Grab-the-scene direction: dragging up raises the building (view goes down).
 * Scaled like OrbitControls' pan so the speed tracks zoom distance.
 */
export function dragPanOffset(
  input: DragPanInput,
  out: THREE.Vector3 = new THREE.Vector3()
): THREE.Vector3 {
  const { dx, dy, right, distance, fovDeg, viewportHeight, panSpeed } = input
  out.set(0, 0, 0)
  if (viewportHeight <= 0) {
    return out
  }
  const scale =
    (2 * distance * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2) * panSpeed) / viewportHeight
  const len = Math.hypot(right.x, right.z)
  // Why: right axis can't be straight up/down with up=+Y, but guard the divide anyway.
  if (len > 1e-6) {
    const k = (-dx * scale) / len
    out.x = right.x * k
    out.z = right.z * k
  }
  out.y = dy * scale
  return out
}

/**
 * Apply this frame's share of a pending drag offset to target and camera alike,
 * matching OrbitControls' damping glide (frame-rate independent). Returns true when
 * anything moved; `pending` is reduced by what was applied.
 */
export function applyDragPan(
  pending: THREE.Vector3,
  target: THREE.Vector3,
  camera: THREE.Vector3,
  dtSeconds: number,
  dampingFactor: number
): boolean {
  if (pending.lengthSq() < 1e-8) {
    pending.set(0, 0, 0)
    return false
  }
  const share = 1 - (1 - dampingFactor) ** Math.max(0, dtSeconds * 60)
  step.copy(pending).multiplyScalar(share)
  target.add(step)
  camera.add(step)
  pending.sub(step)
  return true
}
