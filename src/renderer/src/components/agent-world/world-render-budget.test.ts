import { describe, expect, it } from 'vitest'
import {
  characterLod,
  FLOOR_VIEW_LOD_DISTANCE,
  INITIAL_QUALITY_FACTOR,
  LabelBudget,
  pickLabeled,
  qualityForFactor,
  viewLodDistance
} from './world-render-budget'

describe('render budget', () => {
  it('drops distant characters to the simple model with hysteresis', () => {
    expect(characterLod(31, 'full', 30, false)).toBe('simple')
    expect(characterLod(29, 'simple', 30, false)).toBe('simple')
    expect(characterLod(26, 'simple', 30, false)).toBe('full')
    expect(characterLod(80, 'full', 30, true)).toBe('full')
  })

  it('keeps pinned labels and fills the rest with the nearest', () => {
    const picked = pickLabeled(
      [
        { id: 'far-pinned', distance: 90, pinned: true },
        { id: 'c', distance: 9, pinned: false },
        { id: 'a', distance: 3, pinned: false },
        { id: 'b', distance: 5, pinned: false }
      ],
      2
    )
    expect([...picked].sort()).toEqual(['a', 'b', 'far-pinned'])
  })

  it('commits one frame of reports at a time', () => {
    const budget = new LabelBudget()
    budget.cap = 1
    budget.report('x', 4, false)
    budget.report('y', 2, false)
    expect(budget.allows('y')).toBe(false)
    budget.commit()
    expect(budget.allows('y')).toBe(true)
    expect(budget.allows('x')).toBe(false)
    budget.commit()
    expect(budget.allows('y')).toBe(false)
  })

  it('lowers quality as the frame-rate factor drops', () => {
    expect(qualityForFactor(1).name).toBe('high')
    expect(qualityForFactor(0.5)).toMatchObject({ name: 'medium', shadows: false })
    expect(qualityForFactor(0.1).labelCap).toBeLessThan(qualityForFactor(1).labelCap)
  })

  it('opens at the medium tier, without shadows', () => {
    expect(qualityForFactor(INITIAL_QUALITY_FACTOR)).toMatchObject({
      name: 'medium',
      dpr: 1,
      shadows: false
    })
    const budget = new LabelBudget()
    expect(budget.cap).toBe(qualityForFactor(INITIAL_QUALITY_FACTOR).labelCap)
    expect(budget.fullCap).toBe(qualityForFactor(INITIAL_QUALITY_FACTOR).fullCap)
  })

  it('commits the same picks as pickLabeled for both caps, frame after frame', () => {
    const budget = new LabelBudget()
    budget.cap = 3
    budget.fullCap = 5
    let seed = 7
    const random = (): number => {
      seed = (seed * 16807) % 2147483647
      return seed / 2147483647
    }
    for (let frame = 0; frame < 20; frame++) {
      const candidates = Array.from({ length: 4 + (frame % 9) }, (_, i) => ({
        id: `a${i}`,
        distance: Math.round(random() * 10),
        pinned: random() < 0.15
      }))
      for (const c of candidates) {
        budget.report(c.id, c.distance, c.pinned)
      }
      budget.commit()
      for (const c of candidates) {
        expect(budget.allows(c.id)).toBe(pickLabeled(candidates, 3).has(c.id))
        expect(budget.allowsFull(c.id)).toBe(pickLabeled(candidates, 5).has(c.id))
      }
    }
  })
})

describe('view-relative LOD', () => {
  it('keeps the viewed floor full detail even on the low tier', () => {
    const low = qualityForFactor(0)
    expect(viewLodDistance(low, true)).toBe(FLOOR_VIEW_LOD_DISTANCE)
    expect(viewLodDistance(low, false)).toBe(low.lodDistance)
    // default floor framing is ~30m away; the floor's far corner is within the radius
    expect(characterLod(30 + 36, 'full', viewLodDistance(low, true), false)).toBe('full')
  })

  it('caps full rigs to the nearest N, pinned always included', () => {
    const b = new LabelBudget()
    b.fullCap = 1
    b.report('far', 20, false)
    b.report('near', 5, false)
    b.report('sel', 50, true)
    b.commit()
    expect(b.allowsFull('near')).toBe(true)
    expect(b.allowsFull('far')).toBe(false)
    expect(b.allowsFull('sel')).toBe(true)
  })
})
