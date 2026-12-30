import { describe, expect, it } from 'vitest'
import {
  blinkOpenness,
  blinkPeriod,
  breathOffset,
  FACE_SHAPES,
  faceExpression
} from './character-face'

describe('face expression', () => {
  it('maps each real status to its expression', () => {
    expect(faceExpression('working')).toBe('focused')
    expect(faceExpression('blocked')).toBe('frown')
    expect(faceExpression('waiting')).toBe('raised')
    expect(faceExpression('done')).toBe('smile')
    expect(faceExpression('idle')).toBe('neutral')
    expect(faceExpression('something-new')).toBe('neutral')
  })

  it('lowers brows to concentrate, raises them to wait', () => {
    expect(FACE_SHAPES.focused.browLift).toBeLessThan(0)
    expect(FACE_SHAPES.frown.browTilt).toBeGreaterThan(FACE_SHAPES.focused.browTilt)
    expect(FACE_SHAPES.raised.browLift).toBeGreaterThan(0)
    expect(FACE_SHAPES.smile.mouth).toBe('smile')
    expect(FACE_SHAPES.frown.mouth).toBe('frown')
  })
})

describe('blinking', () => {
  const sample = (phase: number, seconds: number): number[] =>
    Array.from({ length: seconds * 100 }, (_, i) => blinkOpenness(i / 100, phase))

  it('keeps eyes open most of the time and blinks every few seconds', () => {
    const open = sample(3.3, 30)
    const closedShare = open.filter((v) => v < 1).length / open.length
    expect(closedShare).toBeGreaterThan(0.02)
    expect(closedShare).toBeLessThan(0.08)
    expect(Math.min(...open)).toBeLessThan(0.2)
    for (const phase of [0, 2.5, 7.1, 9.99]) {
      expect(blinkPeriod(phase)).toBeGreaterThanOrEqual(2.8)
      expect(blinkPeriod(phase)).toBeLessThanOrEqual(5.2)
    }
  })

  it('gives neighbours different blink moments', () => {
    const firstClose = (phase: number): number => sample(phase, 10).findIndex((v) => v < 1)
    expect(firstClose(1.2)).not.toBe(firstClose(4.7))
  })

  it('breathes by a few millimetres only', () => {
    for (let t = 0; t < 8; t += 0.25) {
      expect(Math.abs(breathOffset(t, 2))).toBeLessThanOrEqual(0.006)
    }
  })
})
