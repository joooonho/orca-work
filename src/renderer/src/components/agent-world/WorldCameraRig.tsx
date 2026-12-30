import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { FLOOR_HEIGHT } from '../../../../shared/agent-world-office-layout'
import type { WorldSimulation } from './world-simulation'
import type { MonitorShot } from './useMonitorPanel'
import { MONITOR_FLY_MS } from './world-monitor'
import { applyDragPan } from './world-drag-pan'
import { useWorldDragPan } from './useWorldDragPan'

export type CameraFocus = { id: string; nonce: number }

/**
 * Per-view camera framing (offset from the orbit target). The single-floor
 * angle is steep enough to see over the north wall into the PM office.
 */
const SINGLE_FLOOR_OFFSET = new THREE.Vector3(14, 17, 20)
const OVERVIEW_OFFSET = new THREE.Vector3(30, 14, 38)
/** Close-up used when jumping to an agent that needs attention. */
const AGENT_OFFSET = new THREE.Vector3(5, 7, 8)
const GLIDE_MS = 900
/** Orbit floor that keeps the free camera out of the furniture; lifted for monitor close-ups. */
const FREE_MIN_DISTANCE = 8
const CLOSE_MIN_DISTANCE = 0.3
/** Pan bounds for the orbit target (lot extent around the building). */
const PAN_LIMIT_X = 40
const PAN_LIMIT_Z = 34

/**
 * Keep a panned target on the lot and between the ground floor and the roof of a
 * `floors`-storey building; shifts the camera with it so the view doesn't twist.
 */
export function clampPanTarget(
  target: THREE.Vector3,
  camera: THREE.Vector3,
  floors: number
): boolean {
  const x = THREE.MathUtils.clamp(target.x, -PAN_LIMIT_X, PAN_LIMIT_X)
  const y = THREE.MathUtils.clamp(target.y, 0, Math.max(1, floors) * FLOOR_HEIGHT)
  const z = THREE.MathUtils.clamp(target.z, -PAN_LIMIT_Z, PAN_LIMIT_Z)
  const dx = x - target.x
  const dy = y - target.y
  const dz = z - target.z
  if (dx === 0 && dy === 0 && dz === 0) {
    return false
  }
  target.set(x, y, z)
  camera.x += dx
  camera.y += dy
  camera.z += dz
  return true
}

type Glide = {
  start: number
  ms: number
  fromTarget: THREE.Vector3
  fromCamera: THREE.Vector3
  toTarget: THREE.Vector3
  toCamera: THREE.Vector3
  /** Restore the orbit distance floor when this glide lands (return from a monitor). */
  release?: boolean
}

/**
 * Glide target and camera to the framing for the selected view (or a focused
 * agent), then hand control back to the user. The move also forces drei Html
 * to re-test label occlusion, which it only does when the camera moves.
 */
export function WorldCameraRig({
  targetY,
  viewKey,
  focus,
  sim,
  shot,
  floors,
  overviewScale = 1
}: {
  /** Pull the exterior shot back for taller buildings (1 = up to 6 floors). */
  overviewScale?: number
  /** Storey count; caps how high a drag can lift the view. */
  floors: number
  targetY: number
  viewKey: string
  focus: CameraFocus | null
  sim: WorldSimulation
  /** Monitor shot to hold; null hands the camera back to the user. */
  shot: MonitorShot | null
}): null {
  const controls = useThree((s) => s.controls) as OrbitControlsImpl | null
  const camera = useThree((s) => s.camera)
  // Why: FrameThrottle caps idle frames; draw the glide's first step now, later steps fire
  // controls `change` and stay uncapped.
  const invalidate = useThree((s) => s.invalidate)
  const glide = useRef<Glide | null>(null)
  const dragPan = useWorldDragPan(controls)
  /** Free-orbit pose saved when a monitor shot starts, restored when it ends. */
  const saved = useRef<{ target: THREE.Vector3; camera: THREE.Vector3; viewKey: string } | null>(
    null
  )
  const shotRef = useRef(shot)
  shotRef.current = shot
  const viewRef = useRef({ viewKey, targetY, overviewScale })
  viewRef.current = { viewKey, targetY, overviewScale }
  useEffect(() => {
    // Why: a monitor shot owns the camera; floor/focus changes it caused must not fight it.
    if (!controls || shotRef.current) {
      return
    }
    const agent = focus ? sim.get(focus.id) : undefined
    const toTarget = agent
      ? new THREE.Vector3(agent.x, agent.floor * FLOOR_HEIGHT + 0.9, agent.z)
      : new THREE.Vector3(1, targetY + 0.6, -0.5)
    const offset = agent
      ? AGENT_OFFSET
      : viewKey === 'all'
        ? OVERVIEW_OFFSET.clone().multiplyScalar(overviewScale)
        : SINGLE_FLOOR_OFFSET
    glide.current = {
      start: performance.now(),
      ms: GLIDE_MS,
      fromTarget: controls.target.clone(),
      fromCamera: camera.position.clone(),
      toTarget,
      toCamera: toTarget.clone().add(offset)
    }
    invalidate()
  }, [targetY, viewKey, focus, sim, controls, camera, overviewScale, invalidate])
  const shotKey = shot?.key ?? null
  useEffect(() => {
    const pose = shotRef.current?.pose
    if (!controls) {
      return
    }
    const view = viewRef.current
    if (pose) {
      if (!saved.current) {
        saved.current = {
          target: controls.target.clone(),
          camera: camera.position.clone(),
          viewKey: view.viewKey
        }
      }
      controls.minDistance = CLOSE_MIN_DISTANCE
      glide.current = {
        start: performance.now(),
        ms: MONITOR_FLY_MS,
        fromTarget: controls.target.clone(),
        fromCamera: camera.position.clone(),
        toTarget: pose.target.clone(),
        toCamera: pose.camera.clone()
      }
      invalidate()
      return
    }
    const back = saved.current
    if (!back) {
      return
    }
    saved.current = null
    // Why: if the floor changed under the panel, the saved pose frames the wrong storey.
    const same = back.viewKey === view.viewKey
    const toTarget = same ? back.target : new THREE.Vector3(1, view.targetY + 0.6, -0.5)
    const toCamera = same
      ? back.camera
      : toTarget
          .clone()
          .add(
            view.viewKey === 'all'
              ? OVERVIEW_OFFSET.clone().multiplyScalar(view.overviewScale)
              : SINGLE_FLOOR_OFFSET
          )
    glide.current = {
      start: performance.now(),
      ms: MONITOR_FLY_MS,
      fromTarget: controls.target.clone(),
      fromCamera: camera.position.clone(),
      toTarget,
      toCamera,
      release: true
    }
    invalidate()
  }, [shotKey, controls, camera, invalidate])
  useFrame((_, delta) => {
    const g = glide.current
    if (!controls) {
      return
    }
    if (!g) {
      const panned = applyDragPan(
        dragPan,
        controls.target,
        camera.position,
        delta,
        controls.dampingFactor
      )
      // Why: keep the rest of a drag that hits a bound; the other axis must still glide.
      const clamped = !shotRef.current && clampPanTarget(controls.target, camera.position, floors)
      if (panned || clamped) {
        controls.update()
      }
      return
    }
    // Why: a glide owns the camera; a drag made during it would only be overwritten.
    dragPan.set(0, 0, 0)
    // Why: time-based easing so slow (software GL) frames still land on the framing.
    const t = Math.min(1, (performance.now() - g.start) / g.ms)
    const eased = 1 - (1 - t) ** 3
    controls.target.lerpVectors(g.fromTarget, g.toTarget, eased)
    camera.position.lerpVectors(g.fromCamera, g.toCamera, eased)
    controls.update()
    if (t >= 1) {
      if (g.release) {
        controls.minDistance = FREE_MIN_DISTANCE
      }
      glide.current = null
    }
  })
  return null
}
