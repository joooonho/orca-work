import { describe, expect, it } from 'vitest'
import { FLOOR_DEPTH, FLOOR_WIDTH } from '../../../../shared/agent-world-office-layout'
import {
  FACADE_DESK_SHARE_MAX,
  FACADE_DESK_SHARE_MIN,
  FACADE_PANE_LEVEL_MAX,
  FACADE_PANE_LEVEL_MIN,
  facadeDeskShare,
  facadeLitCount,
  facadeLitRange,
  facadePaneCount,
  facadePaneLevel
} from './facade-lighting'

describe('facadePaneCount', () => {
  it('matches the open floor window wall spacing (13 long, 8 short)', () => {
    expect(facadePaneCount(FLOOR_WIDTH)).toBe(13)
    expect(facadePaneCount(FLOOR_DEPTH)).toBe(8)
  })

  it('never returns fewer than one pane', () => {
    expect(facadePaneCount(0)).toBe(1)
    expect(facadePaneCount(1)).toBe(1)
  })
})

describe('facadeLitCount', () => {
  it('is dark when nobody works', () => {
    expect(facadeLitCount(13, 0)).toBe(0)
    expect(facadeLitCount(13, -3)).toBe(0)
  })

  it('lights every pane on the face for a single worker', () => {
    expect(facadeLitCount(8, 1)).toBe(8)
    expect(facadeLitCount(13, 1)).toBe(13)
  })

  it('stays fully lit however many agents work', () => {
    for (const working of [2, 3, 6, 12, 40]) {
      expect(facadeLitCount(13, working)).toBe(13)
      expect(facadeLitCount(8, working)).toBe(8)
    }
  })

  it('is dark on a face with no panes', () => {
    expect(facadeLitCount(0, 3)).toBe(0)
  })
})

describe('facadeLitRange', () => {
  it('is an empty range when nothing is lit', () => {
    const r = facadeLitRange(13, 0)
    expect(r.end - r.start).toBe(0)
  })

  it('returns one contiguous block centred on the face', () => {
    expect(facadeLitRange(13, 3)).toEqual({ start: 5, end: 8 })
    expect(facadeLitRange(8, 4)).toEqual({ start: 2, end: 6 })
    expect(facadeLitRange(8, 3)).toEqual({ start: 2, end: 5 })
  })

  it('covers the whole face at saturation and clamps overflow', () => {
    expect(facadeLitRange(8, 8)).toEqual({ start: 0, end: 8 })
    expect(facadeLitRange(8, 20)).toEqual({ start: 0, end: 8 })
  })

  it('keeps already-lit panes lit as the count grows', () => {
    for (let lit = 1; lit < 13; lit++) {
      const a = facadeLitRange(13, lit)
      const b = facadeLitRange(13, lit + 1)
      expect(b.start).toBeLessThanOrEqual(a.start)
      expect(b.end).toBeGreaterThanOrEqual(a.end)
    }
  })
})

describe('facadePaneLevel', () => {
  const panes = Array.from({ length: 13 }, (_, i) => facadePaneLevel(i))

  it('stays inside the documented brightness band', () => {
    for (const level of panes) {
      expect(level).toBeGreaterThanOrEqual(FACADE_PANE_LEVEL_MIN)
      expect(level).toBeLessThanOrEqual(FACADE_PANE_LEVEL_MAX)
    }
  })

  it('is a pure function of the pane index (no per-frame flicker)', () => {
    expect(Array.from({ length: 13 }, (_, i) => facadePaneLevel(i))).toEqual(panes)
  })

  it('actually varies across a face', () => {
    const spread = Math.max(...panes) - Math.min(...panes)
    expect(spread).toBeGreaterThan((FACADE_PANE_LEVEL_MAX - FACADE_PANE_LEVEL_MIN) / 2)
  })
})

describe('facadeDeskShare', () => {
  it('stays inside the desk-height band and is stable', () => {
    for (let i = 0; i < 13; i++) {
      expect(facadeDeskShare(i)).toBeGreaterThanOrEqual(FACADE_DESK_SHARE_MIN)
      expect(facadeDeskShare(i)).toBeLessThanOrEqual(FACADE_DESK_SHARE_MAX)
      expect(facadeDeskShare(i)).toBe(facadeDeskShare(i))
    }
  })

  it('is not the same as the light level pattern', () => {
    const levels = Array.from({ length: 8 }, (_, i) => facadePaneLevel(i))
    const desks = Array.from({ length: 8 }, (_, i) => facadeDeskShare(i))
    const norm = (v: number[], lo: number, hi: number) => v.map((x) => (x - lo) / (hi - lo))
    expect(norm(desks, FACADE_DESK_SHARE_MIN, FACADE_DESK_SHARE_MAX)).not.toEqual(
      norm(levels, FACADE_PANE_LEVEL_MIN, FACADE_PANE_LEVEL_MAX)
    )
  })
})
