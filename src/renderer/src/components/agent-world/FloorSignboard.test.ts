// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'

describe('signTexture cache', () => {
  it('stays bounded and disposes evicted textures', async () => {
    const ctx = new Proxy(
      {},
      { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => {}) }
    )
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never)
    const { signTexture, signCacheSize, SIGN_CACHE_MAX } = await import('./FloorSignboard')
    const first = signTexture(1, 'name-0', '#ff0000', 'lit')
    const dispose = vi.spyOn(first, 'dispose')
    for (let i = 1; i <= SIGN_CACHE_MAX + 10; i++) {
      signTexture(1, `name-${i}`, '#ff0000', 'lit')
    }
    expect(signCacheSize()).toBe(SIGN_CACHE_MAX)
    expect(dispose).toHaveBeenCalled()
  })

  it('clearSignTextureCache disposes every cached texture', async () => {
    const { signTexture, signCacheSize, clearSignTextureCache } = await import('./FloorSignboard')
    const tex = signTexture(2, 'clear-me', '#00ff00', 'lit')
    const dispose = vi.spyOn(tex, 'dispose')
    clearSignTextureCache()
    expect(signCacheSize()).toBe(0)
    expect(dispose).toHaveBeenCalled()
  })
})
