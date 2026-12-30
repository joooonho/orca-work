import * as THREE from 'three'
import { FLOOR_HEIGHT } from '../../../../shared/agent-world-office-layout'
import type { WorldResident } from '../../../../shared/agent-world-model'

/**
 * Where each agent's screen sits in the world, and the camera poses used to
 * dolly onto it. Mirrors the furniture: DeskStation puts the monitor 0.86 m in
 * front of the chair at 1.2 m; a sub-agent's high-table laptop is 0.52 m ahead.
 */
export type MonitorAnchor = {
  center: THREE.Vector3
  /** Unit vector from the agent toward the screen (the screen faces back along it). */
  forward: THREE.Vector3
  width: number
  height: number
  floor: number
}

export type CameraPose = { camera: THREE.Vector3; target: THREE.Vector3 }

export type ScreenRect = { left: number; top: number; width: number; height: number }

/** Matches the scene camera so projected rects line up with the rendered monitor. */
export const WORLD_CAMERA_FOV = 38
/** Camera dolly onto the monitor, and the panel expand/collapse, in ms. */
export const MONITOR_FLY_MS = 700
export const MONITOR_PANEL_MS = 380

const DESK_SCREEN = { ahead: 0.86, height: 1.2, width: 0.62, tall: 0.38 }
const LAPTOP_SCREEN = { ahead: 0.52, height: 1.2, width: 0.33, tall: 0.21 }
/** Close shot: the screen fills about half the frame, seen slightly from above. */
const CLOSE_DISTANCE = { desk: 1.25, laptop: 0.75 }
const CLOSE_PITCH = 0.42
/** Wider over-the-shoulder shot kept beside the open panel so the office stays readable. */
const SIDE_BACK = 6.5
const SIDE_UP = 4.5

export function monitorAnchor(resident: WorldResident): MonitorAnchor {
  const spec = resident.role === 'sub' && !resident.seated ? LAPTOP_SCREEN : DESK_SCREEN
  const facing = resident.desk.facing
  // Why: furniture groups rotate local +z by `facing` around y, so +z maps to (sin, 0, cos).
  const forward = new THREE.Vector3(Math.sin(facing), 0, Math.cos(facing))
  const seat = resident.desk.seat
  const center = new THREE.Vector3(
    seat.x + forward.x * spec.ahead,
    resident.floor * FLOOR_HEIGHT + spec.height,
    seat.z + forward.z * spec.ahead
  )
  return { center, forward, width: spec.width, height: spec.tall, floor: resident.floor }
}

/** Camera looking straight at the screen from just behind the chair. */
export function monitorClosePose(anchor: MonitorAnchor): CameraPose {
  const distance = anchor.width < DESK_SCREEN.width ? CLOSE_DISTANCE.laptop : CLOSE_DISTANCE.desk
  const back = anchor.forward.clone().multiplyScalar(-distance * Math.cos(CLOSE_PITCH))
  const camera = anchor.center
    .clone()
    .add(back)
    .add(new THREE.Vector3(0, distance * Math.sin(CLOSE_PITCH), 0))
  return { camera, target: anchor.center.clone() }
}

/** Wider shot of the desk and its neighbours, shown in the strip beside the panel. */
export function monitorSidePose(anchor: MonitorAnchor): CameraPose {
  const camera = anchor.center
    .clone()
    .add(anchor.forward.clone().multiplyScalar(-SIDE_BACK))
    .add(new THREE.Vector3(0, SIDE_UP, 0))
  const target = anchor.center.clone().add(new THREE.Vector3(0, -0.4, 0))
  return { camera, target }
}

/** Screen-space box of the monitor when the camera sits at `pose` in a `width × height` view. */
export function projectMonitorRect(
  anchor: MonitorAnchor,
  pose: CameraPose,
  viewport: { width: number; height: number }
): ScreenRect {
  const camera = new THREE.PerspectiveCamera(
    WORLD_CAMERA_FOV,
    viewport.width / Math.max(1, viewport.height),
    0.05,
    900
  )
  camera.position.copy(pose.camera)
  camera.lookAt(pose.target)
  camera.updateMatrixWorld()
  const right = new THREE.Vector3().crossVectors(anchor.forward, new THREE.Vector3(0, 1, 0))
  const xs: number[] = []
  const ys: number[] = []
  for (const sx of [-0.5, 0.5]) {
    for (const sy of [-0.5, 0.5]) {
      const corner = anchor.center
        .clone()
        .add(right.clone().multiplyScalar(sx * anchor.width))
        .add(new THREE.Vector3(0, sy * anchor.height, 0))
        .project(camera)
      xs.push(((corner.x + 1) / 2) * viewport.width)
      ys.push(((1 - corner.y) / 2) * viewport.height)
    }
  }
  const left = Math.min(...xs)
  const top = Math.min(...ys)
  return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top }
}
