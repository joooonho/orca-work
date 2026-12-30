import { describe, expect, it } from 'vitest'
import { characterAppearance } from './character-appearance'
import { bodyDims, characterTraits, HAIR_STYLES, SIT_HIP, type BodyBuild } from './character-traits'

const BUILDS: BodyBuild[] = ['regular', 'tall', 'stocky']

describe('character traits', () => {
  it('is stable per paneKey', () => {
    expect(characterTraits('pane-a')).toEqual(characterTraits('pane-a'))
  })

  it('spreads every hair style, all builds and some glasses over a team', () => {
    const traits = Array.from({ length: 200 }, (_, i) => characterTraits(`pane-${i}`))
    expect(new Set(traits.map((t) => t.hairStyle))).toEqual(new Set(HAIR_STYLES))
    expect(new Set(traits.map((t) => t.build))).toEqual(new Set(BUILDS))
    const glasses = traits.filter((t) => t.glasses).length / traits.length
    expect(glasses).toBeGreaterThan(0.15)
    expect(glasses).toBeLessThan(0.45)
  })

  it('keeps the shirt colour tied to the agent family', () => {
    expect(characterAppearance('pane-1', 'claude').shirt).toBe('#d97757')
    expect(characterAppearance('pane-2', 'Codex').shirt).toBe('#10a37f')
    expect(characterAppearance('pane-1', 'claude').hairStyle).toBe(
      characterTraits('pane-1').hairStyle
    )
  })
})

describe('body dims', () => {
  it('keeps the regular figure at the furniture-matched proportions', () => {
    const d = bodyDims('regular')
    expect(d.standHip).toBeCloseTo(0.9, 5)
    expect(d.standingHeight).toBeCloseTo(1.845, 3)
  })

  it('varies height within about ±5% of the regular build', () => {
    const regular = bodyDims('regular').standingHeight
    for (const build of BUILDS) {
      const ratio = bodyDims(build).standingHeight / regular
      expect(ratio).toBeGreaterThan(0.95)
      expect(ratio).toBeLessThan(1.05)
    }
    expect(bodyDims('tall').standingHeight).toBeGreaterThan(regular)
    expect(bodyDims('stocky').shoulderWidth).toBeGreaterThan(bodyDims('regular').shoulderWidth)
  })

  it('leaves the seated feet off the floor but close to it for every build', () => {
    for (const build of BUILDS) {
      const d = bodyDims(build)
      // Seated: thigh level at the seat, shin hanging straight down.
      const feet = SIT_HIP - d.shin - 0.09
      expect(feet).toBeGreaterThan(0.05)
      expect(feet).toBeLessThan(0.14)
    }
  })
})
