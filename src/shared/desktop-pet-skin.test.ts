import { describe, expect, it } from 'vitest'
import {
  DESKTOP_PET_STATES,
  createDefaultSkinManifest,
  isAllowedImageFile,
  isSafeSkinFileName,
  parseSkinManifest,
  skinIdFromName,
  skinReferencedFiles
} from './desktop-pet-skin'

describe('parseSkinManifest', () => {
  it('accepts a full per-state manifest', () => {
    const result = parseSkinManifest({
      id: 'my-car',
      name: 'My Car',
      scale: 1.5,
      speed: 90,
      flipOnDirection: true,
      states: {
        walking: {
          image: 'drive.png',
          frames: 4,
          fps: 12,
          movement: 'walk',
          effect: 'none'
        },
        attention: {
          image: 'honk.gif',
          movement: 'stay',
          effect: 'flash',
          sound: 'honk.mp3'
        },
        sleeping: { image: 'park.webp', movement: 'stay' }
      }
    })
    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.warnings).toEqual([])
    expect(result.manifest.states.walking).toMatchObject({
      image: 'drive.png',
      frames: 4,
      fps: 12
    })
    expect(result.manifest.states.attention.sound).toBe('honk.mp3')
    expect(result.manifest.states.attention.effect).toBe('flash')
    // Unspecified states keep defaults.
    expect(result.manifest.states.idle.image).toBeNull()
    expect(skinReferencedFiles(result.manifest).sort()).toEqual(
      ['drive.png', 'honk.gif', 'honk.mp3', 'park.webp'].sort()
    )
  })

  it('accepts JSON text and a single default image', () => {
    const result = parseSkinManifest(JSON.stringify({ id: 'one', defaultImage: 'pet.apng' }))
    expect(result.ok && result.manifest.defaultImage).toBe('pet.apng')
  })

  it('rejects bad JSON, non-objects, unsafe or reserved ids', () => {
    expect(parseSkinManifest('{nope').ok).toBe(false)
    expect(parseSkinManifest([]).ok).toBe(false)
    expect(parseSkinManifest({ id: '../evil' }).ok).toBe(false)
    expect(parseSkinManifest({ id: 'Upper' }).ok).toBe(false)
    expect(parseSkinManifest({ id: 'builtin' }).ok).toBe(false)
  })

  it('drops traversal paths and disallowed types with warnings', () => {
    const result = parseSkinManifest({
      id: 'x',
      defaultImage: '../../etc/passwd.png',
      states: {
        idle: { image: 'run.exe' },
        working: { image: 'sub/dir.png', sound: 'beep.exe' }
      }
    })
    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.manifest.defaultImage).toBeNull()
    expect(result.manifest.states.idle.image).toBeNull()
    expect(result.manifest.states.working.image).toBeNull()
    expect(result.manifest.states.working.sound).toBeNull()
    expect(result.warnings).toHaveLength(4)
  })

  it('clamps numbers and falls back on unknown enums', () => {
    const result = parseSkinManifest({
      id: 'x',
      scale: 99,
      speed: -5,
      states: {
        walking: { frames: 1000, fps: 0, movement: 'fly', effect: 'explode' }
      }
    })
    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.manifest.scale).toBe(4)
    expect(result.manifest.speed).toBe(5)
    expect(result.manifest.states.walking).toMatchObject({
      frames: 64,
      fps: 1,
      movement: 'walk',
      effect: 'none'
    })
  })
})

describe('skin helpers', () => {
  it('default manifest covers every state', () => {
    const manifest = createDefaultSkinManifest()
    expect(Object.keys(manifest.states).sort()).toEqual([...DESKTOP_PET_STATES].sort())
  })

  it('validates file names and image types', () => {
    expect(isSafeSkinFileName('a.png')).toBe(true)
    expect(isSafeSkinFileName('../a.png')).toBe(false)
    expect(isSafeSkinFileName('a/b.png')).toBe(false)
    expect(isSafeSkinFileName('.hidden.png')).toBe(false)
    expect(isAllowedImageFile('x.GIF')).toBe(true)
    expect(isAllowedImageFile('x.svg')).toBe(true)
    expect(isAllowedImageFile('x.jpg')).toBe(false)
  })

  it('derives unique ids', () => {
    expect(skinIdFromName('My Car!', new Set())).toBe('my-car')
    expect(skinIdFromName('My Car', new Set(['my-car']))).toBe('my-car-2')
    expect(skinIdFromName('builtin', new Set())).toBe('builtin-1')
    expect(skinIdFromName('한글', new Set())).toBe('skin')
  })
})
