import { describe, expect, it } from 'vitest'
import {
  BACKGROUND_FRAME_MS,
  BACKGROUND_IDLE_AFTER_MS,
  BACKGROUND_IDLE_FRAME_MS,
  backgroundFrameMs,
  FOCUSED_FRAME_MS,
  FramePace,
  frameIntervalMs,
  INTERACTION_GRACE_MS,
  isInteracting,
  monitorBounds,
  type FrameState
} from './useFrameThrottle'

describe('backgroundFrameMs', () => {
  it('keeps ~15 fps right after the window loses focus', () => {
    expect(backgroundFrameMs(0)).toBe(BACKGROUND_FRAME_MS)
  })
  it('drops to the idle rate once the window has been unfocused for a while', () => {
    expect(backgroundFrameMs(BACKGROUND_IDLE_AFTER_MS)).toBe(BACKGROUND_IDLE_FRAME_MS)
    expect(BACKGROUND_IDLE_FRAME_MS).toBeGreaterThan(BACKGROUND_FRAME_MS)
  })
})

describe('frameIntervalMs', () => {
  const base: FrameState = { hidden: false, focused: true, blurredForMs: 0, interacting: false }

  it('caps a focused, idle window at ~30 fps', () => {
    expect(frameIntervalMs(base)).toBe(FOCUSED_FRAME_MS)
    expect(1000 / FOCUSED_FRAME_MS).toBeCloseTo(30, 0)
  })
  it('draws every frame while the camera is being moved', () => {
    expect(frameIntervalMs({ ...base, interacting: true })).toBe(0)
    expect(frameIntervalMs({ ...base, focused: false, interacting: true })).toBe(0)
  })
  it('keeps the unfocused rates', () => {
    const blurred = { ...base, focused: false }
    expect(frameIntervalMs(blurred)).toBe(BACKGROUND_FRAME_MS)
    expect(frameIntervalMs({ ...blurred, blurredForMs: BACKGROUND_IDLE_AFTER_MS })).toBe(
      BACKGROUND_IDLE_FRAME_MS
    )
  })
  it('ignores time since blur while focused', () => {
    expect(frameIntervalMs({ ...base, blurredForMs: BACKGROUND_IDLE_AFTER_MS })).toBe(
      FOCUSED_FRAME_MS
    )
  })
  it('stops drawing a hidden window, even mid-interaction', () => {
    expect(frameIntervalMs({ ...base, hidden: true })).toBeNull()
    expect(frameIntervalMs({ ...base, hidden: true, interacting: true })).toBeNull()
  })
})

describe('isInteracting', () => {
  it('holds for the whole drag', () => {
    expect(isInteracting(true, 60_000)).toBe(true)
  })
  it('lasts a short grace after the camera last moved', () => {
    expect(isInteracting(false, 0)).toBe(true)
    expect(isInteracting(false, INTERACTION_GRACE_MS - 1)).toBe(true)
    expect(isInteracting(false, INTERACTION_GRACE_MS)).toBe(false)
    expect(isInteracting(false, Infinity)).toBe(false)
  })
})

describe('monitorBounds', () => {
  it("matches drei's defaults when uncapped", () => {
    expect(monitorBounds(60, Infinity)).toEqual([40, 60])
    expect(monitorBounds(120, Infinity)).toEqual([60, 100])
  })
  it('scales the bounds to a lower cap so a throttled rate is not read as slow', () => {
    expect(monitorBounds(60, 1000 / FOCUSED_FRAME_MS)[0]).toBeCloseTo(20.2, 1)
    expect(monitorBounds(60, 1000 / FOCUSED_FRAME_MS)[1]).toBeCloseTo(30.3, 1)
    const [lower] = monitorBounds(120, 1000 / BACKGROUND_IDLE_FRAME_MS)
    expect(lower).toBeLessThan(4)
  })
})

describe('FramePace', () => {
  it('judges a window by the lowest cap it contained', () => {
    const pace = new FramePace()
    pace.setCap(FOCUSED_FRAME_MS)
    pace.setUncapped(true)
    // a drag at the end of a capped window must not use the uncapped bounds
    expect(pace.bounds(60)[1]).toBeCloseTo(30.3, 1)
    // a window spent entirely dragging uses drei's defaults
    expect(pace.bounds(60)).toEqual([40, 60])
    pace.setUncapped(false)
    expect(pace.bounds(60)[1]).toBeCloseTo(30.3, 1)
  })
  it('ignores the hidden state, which samples nothing', () => {
    const pace = new FramePace()
    pace.setCap(BACKGROUND_FRAME_MS)
    pace.bounds(60)
    pace.setCap(null)
    expect(pace.bounds(60)[1]).toBeCloseTo(1000 / BACKGROUND_FRAME_MS, 5)
  })
})
