import { describe, expect, it } from 'vitest'
import { armHand, armReach, shoulderRelative } from './character-arm-reach'
import { poseTarget } from './character-poses'
import { bodyDims, SIT_HIP, type BodyBuild } from './character-traits'

const BUILDS: BodyBuild[] = ['regular', 'tall', 'stocky']

describe('arm reach', () => {
  it('puts the hand on reachable targets', () => {
    for (const [dy, dz] of [
      [-0.3, 0.3],
      [0, 0.4],
      [0.2, 0.15],
      [-0.45, 0.05]
    ]) {
      const r = armReach(dy, dz, 0.26, 0.245)
      const hand = armHand(r.shoulder, r.elbow, 0.26, 0.245)
      expect(hand.dy).toBeCloseTo(dy, 4)
      expect(hand.dz).toBeCloseTo(dz, 4)
      // The elbow folds forward only.
      expect(r.elbow).toBeLessThanOrEqual(0)
    }
  })

  it('stretches toward targets out of reach instead of failing', () => {
    const r = armReach(0, 2, 0.26, 0.245)
    expect(Number.isFinite(r.shoulder)).toBe(true)
    // Nearly straight: the reach clamps just short of full extension.
    expect(r.elbow).toBeGreaterThan(-0.1)
  })

  it('accounts for the torso lean', () => {
    const upright = shoulderRelative(0.56, 0.5, 0, 0.8, 0.5)
    expect(upright.dy).toBeCloseTo(0.8 - 1.06, 5)
    expect(upright.dz).toBeCloseTo(0.5, 5)
    // Leaning forward brings the shoulder closer to a target in front.
    const forward = shoulderRelative(0.56, 0.5, -0.2, 0.8, 0.5)
    expect(Math.hypot(forward.dy, forward.dz)).toBeLessThan(Math.hypot(upright.dy, upright.dz))
  })
})

describe('pose targets', () => {
  it('seats every build at the chair height and types with bent elbows', () => {
    for (const build of BUILDS) {
      const dims = bodyDims(build)
      const t = poseTarget('sit-type', 0, 'calm', false, dims)
      expect(t.hipY).toBe(SIT_HIP)
      for (const side of [0, 1]) {
        expect(t.elbow[side]).toBeLessThan(-0.4)
        // Hands land on the keyboard (desk at z ≈ 0.5, y ≈ 0.81 in the seat frame).
        const hand = armHand(t.shoulder[side], t.elbow[side], dims.upperArm, dims.forearm)
        const target = shoulderRelative(t.hipY, dims.shoulderY, t.lean, 0.81, 0.5)
        expect(Math.hypot(hand.dy - target.dy, hand.dz - target.dz)).toBeLessThan(0.08)
      }
    }
  })

  it('stands at the build hip height', () => {
    const tall = bodyDims('tall')
    expect(poseTarget('stand', 0, 'calm', false, tall).hipY).toBeCloseTo(tall.standHip, 5)
  })

  it('folds the arms when blocked and raises a hand when waiting', () => {
    const dims = bodyDims('regular')
    const blocked = poseTarget('stand', 0, 'blocked', false, dims)
    expect(blocked.elbow[0]).toBeLessThan(-1.5)
    expect(blocked.twist[0]).toBeGreaterThan(1)
    const waiting = poseTarget('stand', 0, 'waiting', false, dims)
    expect(waiting.shoulder[1]).toBeLessThan(-2.5)
  })

  it('brings the handset up with a folded right arm over any pose', () => {
    const dims = bodyDims('regular')
    const t = poseTarget('sit-type', 1, 'calm', true, dims)
    expect(t.elbow[1]).toBeLessThan(-2)
    expect(t.shoulder[1]).toBeLessThan(-1.5)
    // The left hand keeps typing.
    expect(t.elbow[0]).toBe(poseTarget('sit-type', 1, 'calm', false, dims).elbow[0])
  })

  it('shows the cup only on a coffee break', () => {
    const dims = bodyDims('regular')
    expect(poseTarget('stand-coffee', 0, 'calm', false, dims).cup).toBe(true)
    expect(poseTarget('walk', 0, 'calm', false, dims).cup).toBe(false)
  })
})
