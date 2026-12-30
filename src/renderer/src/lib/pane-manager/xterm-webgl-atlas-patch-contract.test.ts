/**
 * Contract test for Orca's patch to the vendored @xterm/addon-webgl
 * (config/patches/@xterm__addon-webgl@0.20.0-beta.286.patch).
 *
 * The addon's link render layer acquired a glyph atlas it never draws with,
 * keyed by the same terminal as the WebGL renderer but with a different max
 * texture size. The shared cache keeps one entry per terminal, so every resize
 * or theme change disposed the renderer's in-use atlas and warmed a throwaway
 * one. The renderer kept drawing into the disposed atlas, which re-attached its
 * hidden tmp canvas to the terminal element where nothing removed it again —
 * the stray `display:none` canvases that piled up in long sessions.
 *
 * If a patch regeneration or xterm upgrade drops either edit, these fail.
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

describe('@xterm/addon-webgl atlas patch contract', () => {
  for (const { name, source } of bundles) {
    it(`keeps the link layer off the shared atlas cache (${name})`, () => {
      expect(source).toMatch(/_refreshCharAtlas\(\w+,\w+\)\{\}/)
      expect(source).not.toMatch(/_refreshCharAtlas\(\w+,\w+\)\{;this\._deviceCharWidth/)
    })

    it(`never re-attaches a disposed atlas's tmp canvas (${name})`, () => {
      expect(source).toContain('dispose(){this._isAtlasDisposed=true,this._tmpCanvas.remove();')
      expect(source).toMatch(/\w+&&!this\._isAtlasDisposed&&this\._tmpCanvas\.parentElement!==\w+/)
    })
  }
})
