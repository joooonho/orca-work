import { describe, expect, it } from 'vitest'
import { roundedBoxGeometry, sharedGeometry, sharedMaterial } from './world-static-batch'

describe('shared scene resources', () => {
  it('returns one material per distinct look', () => {
    const a = sharedMaterial({ color: '#123456', roughness: 0.5 })
    expect(sharedMaterial({ color: '#123456', roughness: 0.5 })).toBe(a)
    expect(sharedMaterial({ color: '#123456', roughness: 0.6 })).not.toBe(a)
    expect(sharedMaterial({ color: '#123456', roughness: 0.5, emissive: '#ffffff' })).not.toBe(a)
  })

  it('memoizes geometry by key and rounded boxes by shape', () => {
    let made = 0
    const make = () => {
      made++
      return roundedBoxGeometry(0.2, 0.2, 0.2, 0.05)
    }
    expect(sharedGeometry('test-key', make)).toBe(sharedGeometry('test-key', make))
    expect(made).toBe(1)
    expect(roundedBoxGeometry(0.3, 0.4, 0.2, 0.05)).toBe(roundedBoxGeometry(0.3, 0.4, 0.2, 0.05))
    expect(roundedBoxGeometry(0.3, 0.4, 0.2, 0.05)).not.toBe(
      roundedBoxGeometry(0.3, 0.4, 0.21, 0.05)
    )
  })
})
