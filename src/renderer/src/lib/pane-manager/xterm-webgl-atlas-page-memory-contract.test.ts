/**
 * Contract test for the atlas-page memory bound in Orca's
 * @xterm/addon-webgl patch (config/patches/@xterm__addon-webgl@0.20.0-beta.286.patch).
 *
 * Atlas pages are 2D canvases whose pixel stores live in the renderer's native
 * heap (macOS vmmap tag 253), not the V8 heap. Upstream merges four full pages
 * into one twice as wide, up to the device max texture size (16384 on Apple
 * GPUs = 1GB per page), and drops merged-away / evicted pages without freeing
 * their bitmaps, leaving them to GC of a wrapper V8 thinks is tiny. Long CJK /
 * colour-heavy agent output kept rasterizing new glyphs, so the renderer's
 * native memory grew cold and unbounded until the OOM crash.
 *
 * The patch caps merges at 2048px pages and zeroes every dropped page's canvas
 * so its backing store is released immediately. If a patch regeneration or
 * xterm upgrade drops either edit, these fail.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'

const addonLibDir = dirname(createRequire(import.meta.url).resolve('@xterm/addon-webgl'))
const bundles = ['addon-webgl.js', 'addon-webgl.mjs'].map((name) => ({
  name,
  source: readFileSync(join(addonLibDir, name), 'utf8')
}))

describe('@xterm/addon-webgl atlas page memory contract', () => {
  for (const { name, source } of bundles) {
    it(`caps merged atlas pages at 2048px (${name})`, () => {
      expect(source).toMatch(/canvas\.width<?\*?2?<=Math\.min\(\w+\.maxTextureSize\|\|4096,2048\)/)
      expect(source).not.toMatch(/canvas\.width\*?2?<=\(\w+\.maxTextureSize\|\|4096\)/)
    })

    it(`frees merged-away page bitmaps right after the merge copy (${name})`, () => {
      expect(source).toMatch(
        /_onRemoveTextureAtlasCanvas\.fire\((\w+)\.canvas\),\1\.canvas\.width=0,\1\.canvas\.height=0;(?:let|const) \w+=this\._activePages\.indexOf/
      )
    })

    it(`frees evicted and disposed page bitmaps (${name})`, () => {
      expect(source).toMatch(
        /_evictAllPages\(\)\{for\((?:let|const) (\w+) of this\._pages\)this\._onRemoveTextureAtlasCanvas\.fire\(\1\.canvas\),\1\.canvas\.remove\(\),\1\.canvas\.width=0,\1\.canvas\.height=0;/
      )
      expect(source).toMatch(
        /for\((?:let|const) (\w+) of this\.pages\)\1\.canvas\.remove\(\),\1\.canvas\.width=0,\1\.canvas\.height=0;/
      )
    })
  }
})
