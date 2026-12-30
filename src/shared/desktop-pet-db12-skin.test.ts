import { describe, expect, it } from 'vitest'
import { DESKTOP_PET_STATES, parseSkinManifest } from './desktop-pet-skin'
import {
  db12FrameCount,
  db12SkinManifest,
  db12SpriteSheetSvg,
  resolvedDb12Skin
} from './desktop-pet-db12-skin'

describe('DB12 fan skin', () => {
  it('round-trips through the manifest parser', () => {
    const manifest = db12SkinManifest()
    const parsed = parseSkinManifest(manifest)
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.warnings).toEqual([])
      expect(parsed.manifest).toEqual(manifest)
    }
  })

  it('drives while working, flashes in place for needs-me, parks to sleep', () => {
    const { states, flipOnDirection } = db12SkinManifest()
    expect(flipOnDirection).toBe(true)
    expect(states.working.movement).toBe('walk')
    expect(states.attention).toMatchObject({
      movement: 'stay',
      effect: 'bounce'
    })
    expect(states.sleeping.movement).toBe('stay')
    expect(db12FrameCount('walking')).toBeGreaterThanOrEqual(2)
  })

  it('emits a sprite sheet per state sized to its frame count', () => {
    for (const state of DESKTOP_PET_STATES) {
      const svg = db12SpriteSheetSvg(state)
      expect(svg).toContain(`width="${80 * db12FrameCount(state)}"`)
      expect(svg).not.toMatch(/<image|href=/)
    }
    const skin = resolvedDb12Skin()
    expect(Object.keys(skin.assets)).toHaveLength(DESKTOP_PET_STATES.length)
  })
})
