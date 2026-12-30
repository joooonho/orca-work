import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { FLOOR_HEIGHT } from '../../../../shared/agent-world-office-layout'
import { clampPanTarget } from './WorldCameraRig'
import { applyDragPan, dragPanOffset, type DragPanInput } from './world-drag-pan'

describe('clampPanTarget', () => {
  it('leaves an in-bounds target alone', () => {
    const t = new THREE.Vector3(1, 0.6, 1)
    expect(clampPanTarget(t, new THREE.Vector3(30, 14, 38), 6)).toBe(false)
  })
  it('pulls a runaway target back and drags the camera with it', () => {
    const t = new THREE.Vector3(500, -3, 0)
    const c = new THREE.Vector3(530, 11, 38)
    expect(clampPanTarget(t, c, 6)).toBe(true)
    expect(t.x).toBe(40)
    expect(t.y).toBe(0)
    expect(c.x).toBe(70)
    expect(c.y).toBe(14)
  })
  it('caps the height at the roof of the actual building', () => {
    const t = new THREE.Vector3(0, 100, 0)
    const c = new THREE.Vector3(10, 110, 10)
    expect(clampPanTarget(t, c, 4)).toBe(true)
    expect(t.y).toBeCloseTo(4 * FLOOR_HEIGHT)
    expect(c.y).toBeCloseTo(4 * FLOOR_HEIGHT + 10)
    expect(c.x).toBe(10)
  })
  it('lets a taller building be viewed higher up', () => {
    const t = new THREE.Vector3(0, 15 * FLOOR_HEIGHT, 0)
    expect(clampPanTarget(t, new THREE.Vector3(0, 70, 30), 16)).toBe(false)
    expect(clampPanTarget(t, new THREE.Vector3(0, 70, 30), 6)).toBe(true)
  })
})

/** Camera looking down at the building from the overview corner. */
function input(over: Partial<DragPanInput> = {}): DragPanInput {
  const camera = new THREE.PerspectiveCamera(38)
  camera.position.set(30, 14, 38)
  camera.lookAt(0, 0, 0)
  camera.updateMatrix()
  return {
    dx: 0,
    dy: 0,
    right: new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0),
    distance: camera.position.length(),
    fovDeg: 38,
    viewportHeight: 800,
    panSpeed: 1.2,
    ...over
  }
}

describe('dragPanOffset', () => {
  it('moves only along world Y for a vertical drag', () => {
    const o = dragPanOffset(input({ dy: -40 }))
    expect(o.x).toBeCloseTo(0, 12)
    expect(o.z).toBeCloseTo(0, 12)
    // Dragging up grabs the scene upward: the view goes down.
    expect(o.y).toBeLessThan(0)
  })
  it('never changes height for a sideways drag', () => {
    const o = dragPanOffset(input({ dx: 60 }))
    expect(o.y).toBeCloseTo(0, 12)
    expect(Math.hypot(o.x, o.z)).toBeGreaterThan(0)
    // Dragging right slides the view left (against the camera's right axis).
    expect(o.dot(input().right)).toBeLessThan(0)
  })
  it('keeps a sideways drag on the ground even when the right axis tilts', () => {
    const o = dragPanOffset(input({ dx: 60, right: new THREE.Vector3(0.6, 0.8, 0) }))
    expect(o.y).toBeCloseTo(0, 12)
    expect(o.z).toBeCloseTo(0, 12)
    expect(o.x).toBeLessThan(0)
  })
  it('scales with camera distance and pan speed', () => {
    const near = dragPanOffset(input({ dx: 30, dy: 20, distance: 10 }))
    const far = dragPanOffset(input({ dx: 30, dy: 20, distance: 20 }))
    expect(far.x).toBeCloseTo(near.x * 2)
    expect(far.y).toBeCloseTo(near.y * 2)
    const fast = dragPanOffset(input({ dy: 20, distance: 10, panSpeed: 2.4 }))
    expect(fast.y).toBeCloseTo(near.y * 2)
  })
  it('matches OrbitControls pan scale', () => {
    const o = dragPanOffset(input({ dy: 100, distance: 50, fovDeg: 38, viewportHeight: 800 }))
    const expected = (2 * 50 * Math.tan(THREE.MathUtils.degToRad(19)) * 1.2 * 100) / 800
    expect(o.y).toBeCloseTo(expected)
  })
})

describe('applyDragPan', () => {
  it('moves target and camera by the same amount, keeping the angle', () => {
    const pending = new THREE.Vector3(2, -3, 1)
    const target = new THREE.Vector3(1, 10, -0.5)
    const camera = new THREE.Vector3(31, 24, 37.5)
    const before = camera.clone().sub(target)
    expect(applyDragPan(pending, target, camera, 1 / 60, 0.08)).toBe(true)
    expect(camera.clone().sub(target).distanceTo(before)).toBeLessThan(1e-9)
    expect(target.y).toBeLessThan(10)
  })
  it('eases the whole offset in over time', () => {
    const pending = new THREE.Vector3(0, 5, 0)
    const target = new THREE.Vector3()
    const camera = new THREE.Vector3(0, 10, 20)
    for (let i = 0; i < 600; i++) {
      applyDragPan(pending, target, camera, 1 / 60, 0.08)
    }
    expect(target.y).toBeCloseTo(5)
    expect(camera.y).toBeCloseTo(15)
    expect(applyDragPan(pending, target, camera, 1 / 60, 0.08)).toBe(false)
  })
  it('covers the same ground on slow frames', () => {
    const run = (dt: number, frames: number): number => {
      const pending = new THREE.Vector3(0, 4, 0)
      const target = new THREE.Vector3()
      for (let i = 0; i < frames; i++) {
        applyDragPan(pending, target, new THREE.Vector3(), dt, 0.08)
      }
      return target.y
    }
    expect(run(1 / 10, 3)).toBeCloseTo(run(1 / 60, 18))
  })
})
