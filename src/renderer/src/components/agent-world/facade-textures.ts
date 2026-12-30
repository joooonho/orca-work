import type * as THREE from 'three'
import { facadeDeskShare, facadeLitRange, facadePaneLevel } from './facade-lighting'
import { canvasTexture } from './office-textures'

/**
 * Closed-storey facade glass, its glow mask and the rooftop sign, drawn on canvas and
 * kept in the shared office texture cache (released by `clearOfficeTextureCache`).
 */

/** Day glass tone per face: front/back read lighter than the sides, like sky on real glass. */
export type FacadeTone = 'front' | 'side'
const GLASS_DAY: Record<FacadeTone, string> = { front: '#5b7891', side: '#46607a' }
const GLASS_NIGHT: Record<FacadeTone, string> = { front: '#1b2636', side: '#161f2d' }
const MULLION_DAY = '#d3d9de'
/** Dark mullions at night so lit panes read as separate sheets of glass. */
const MULLION_NIGHT = '#1d2229'
const PANE_PX = 48
const FACADE_PX_H = 128
/** Night ceiling-light strip near the pane top. */
const CEILING_Y = 10
const CEILING_H = 5
/** White veil over a lit day pane, top and bottom alpha: same blue glass, only brighter. */
const DAY_LIT_TOP = 0.38
const DAY_LIT_LOW = 0.28

/**
 * Night interior seen through a lit pane, top to bottom (RGB at full level; each pane is
 * scaled by `facadePaneLevel`): lit ceiling, light strip, a falloff towards the floor.
 */
const NIGHT_CEILING: RGB = [214, 196, 160]
const NIGHT_STRIP: RGB = [255, 238, 204]
const NIGHT_TOP: RGB = [232, 206, 162]
const NIGHT_LOW: RGB = [132, 110, 80]
/** Desks and partitions: a dark band with a ragged top, lit faintly from above. */
const NIGHT_DESK: RGB = [44, 38, 32]
const NIGHT_DESK_EDGE: RGB = [92, 80, 62]

/** Unlit glass at night reflects the sky: a slightly lighter navy at the top. */
const NIGHT_SKY_TOP: RGB = [36, 48, 70]
const NIGHT_SKY_MID: RGB = [15, 20, 32]
const NIGHT_SKY_LOW: RGB = [10, 14, 23]

type RGB = [number, number, number]

function rgb([r, g, b]: RGB, k = 1): string {
  return `rgb(${Math.round(r * k)}, ${Math.round(g * k)}, ${Math.round(b * k)})`
}

function forEachPane(panes: number, draw: (x: number, w: number, index: number) => void): void {
  for (let i = 0; i < panes; i++) {
    draw(i * PANE_PX + 1, PANE_PX - 2, i)
  }
}

/** One lit pane at night: graded ceiling-to-floor light over a dim furniture silhouette. */
function drawNightInterior(ctx: CanvasRenderingContext2D, x: number, w: number, i: number): void {
  const k = facadePaneLevel(i)
  const deskTop = Math.round(FACADE_PX_H * (1 - facadeDeskShare(i)))
  ctx.fillStyle = rgb(NIGHT_CEILING, k)
  ctx.fillRect(x, 0, w, CEILING_Y)
  const fall = ctx.createLinearGradient(0, CEILING_Y + CEILING_H, 0, deskTop)
  fall.addColorStop(0, rgb(NIGHT_TOP, k))
  fall.addColorStop(1, rgb(NIGHT_LOW, k))
  ctx.fillStyle = fall
  ctx.fillRect(x, CEILING_Y, w, deskTop - CEILING_Y)
  ctx.fillStyle = rgb(NIGHT_STRIP, k)
  ctx.fillRect(x, CEILING_Y, w, CEILING_H)
  ctx.fillStyle = rgb(NIGHT_DESK, k)
  ctx.fillRect(x, deskTop, w, FACADE_PX_H - deskTop)
  // Why: a taller partition on one side breaks the band so it reads as furniture, not a sill.
  const partW = Math.round(w * 0.3)
  const partX = i % 2 === 0 ? x : x + w - partW
  ctx.fillRect(partX, deskTop - 7, partW, 7)
  ctx.fillStyle = rgb(NIGHT_DESK_EDGE, k)
  ctx.fillRect(x, deskTop, w, 1)
}

/** Unlit pane at night: dim sky reflection, with one diagonal sheen shared across the face. */
function drawNightSky(ctx: CanvasRenderingContext2D, x: number, w: number, width: number): void {
  const sky = ctx.createLinearGradient(0, 0, 0, FACADE_PX_H)
  sky.addColorStop(0, rgb(NIGHT_SKY_TOP))
  sky.addColorStop(0.55, rgb(NIGHT_SKY_MID))
  sky.addColorStop(1, rgb(NIGHT_SKY_LOW))
  ctx.fillStyle = sky
  ctx.fillRect(x, 0, w, FACADE_PX_H)
  // Why: gradient in face coordinates, so the sheen runs on unbroken across mullions.
  const sheen = ctx.createLinearGradient(0, 0, width, FACADE_PX_H * 3)
  sheen.addColorStop(0.36, 'rgba(110, 132, 172, 0)')
  sheen.addColorStop(0.42, 'rgba(110, 132, 172, 0.16)')
  sheen.addColorStop(0.48, 'rgba(110, 132, 172, 0)')
  ctx.fillStyle = sheen
  ctx.fillRect(x, 0, w, FACADE_PX_H)
}

/** Faint glass layer over lit panes: a cool tint plus one diagonal reflection across the face. */
function drawNightGlass(ctx: CanvasRenderingContext2D, width: number, height = FACADE_PX_H): void {
  ctx.fillStyle = 'rgba(28, 42, 64, 0.14)'
  ctx.fillRect(0, 0, width, height)
  const streak = ctx.createLinearGradient(0, 0, width, height * 3)
  streak.addColorStop(0.3, 'rgba(14, 20, 32, 0)')
  streak.addColorStop(0.42, 'rgba(14, 20, 32, 0.2)')
  streak.addColorStop(0.5, 'rgba(14, 20, 32, 0)')
  streak.addColorStop(0.72, 'rgba(14, 20, 32, 0)')
  streak.addColorStop(0.78, 'rgba(14, 20, 32, 0.12)')
  streak.addColorStop(0.84, 'rgba(14, 20, 32, 0)')
  ctx.fillStyle = streak
  ctx.fillRect(0, 0, width, height)
}

/**
 * One face of a closed storey: a single row of tall panes, one glass tone per face,
 * thin mullions (light by day, dark at night). Lit panes (`facadeLitRange`) are brighter
 * blue glass by day; at night their light lives in `facadeGlowTexture`.
 */
export function facadeGlassTexture(
  panes: number,
  lit: number,
  night: boolean,
  tone: FacadeTone
): THREE.Texture {
  const { start, end } = facadeLitRange(panes, lit)
  return canvasTexture(
    `facade-glass:${tone}:${panes}:${lit}:${night}`,
    panes * PANE_PX,
    FACADE_PX_H,
    (ctx) => {
      ctx.fillStyle = night ? MULLION_NIGHT : MULLION_DAY
      ctx.fillRect(0, 0, panes * PANE_PX, FACADE_PX_H)
      forEachPane(panes, (x, w, i) => {
        if (night) {
          ctx.fillStyle = GLASS_NIGHT[tone]
          ctx.fillRect(x, 0, w, FACADE_PX_H)
          return
        }
        ctx.fillStyle = GLASS_DAY[tone]
        ctx.fillRect(x, 0, w, FACADE_PX_H)
        // Why: only a faint sky reflection along the top, so every pane keeps the same tone.
        const sheen = ctx.createLinearGradient(0, 0, 0, 22)
        sheen.addColorStop(0, 'rgba(255,255,255,0.22)')
        sheen.addColorStop(1, 'rgba(255,255,255,0)')
        ctx.fillStyle = sheen
        ctx.fillRect(x, 0, w, 22)
        if (i >= start && i < end) {
          // Why: no warm interior, desk band or ceiling strip by day; those read as yellow and dirty.
          const veil = ctx.createLinearGradient(0, 0, 0, FACADE_PX_H)
          veil.addColorStop(0, `rgba(255, 255, 255, ${DAY_LIT_TOP})`)
          veil.addColorStop(1, `rgba(255, 255, 255, ${DAY_LIT_LOW})`)
          ctx.fillStyle = veil
          ctx.fillRect(x, 0, w, FACADE_PX_H)
        }
      })
    }
  )
}

/**
 * Emissive mask for `facadeGlassTexture`. By day nothing glows (a lit pane is just brighter
 * glass in the map); at night a lit pane shows the graded interior behind a faint glass
 * layer, and an unlit pane a dim sky reflection so a resting storey keeps its outline.
 */
export function facadeGlowTexture(panes: number, lit: number, night: boolean): THREE.Texture {
  const { start, end } = facadeLitRange(panes, lit)
  return canvasTexture(
    `facade-glow:${panes}:${lit}:${night}`,
    panes * PANE_PX,
    FACADE_PX_H,
    (ctx) => {
      ctx.fillStyle = '#000000'
      ctx.fillRect(0, 0, panes * PANE_PX, FACADE_PX_H)
      if (!night) {
        return
      }
      forEachPane(panes, (x, w, i) => {
        if (i >= start && i < end) {
          drawNightInterior(ctx, x, w, i)
        } else {
          drawNightSky(ctx, x, w, panes * PANE_PX)
        }
      })
      if (end > start) {
        drawNightGlass(ctx, panes * PANE_PX)
      }
    }
  )
}

const DOOR_PX = 256
const DOOR_FRAME = 10
const DOOR_HANDLE_H = 72

/** Lobby seen through the entrance doors at night: same warm grade as the lit panes. */
function drawLobby(ctx: CanvasRenderingContext2D, x: number, w: number): void {
  const floorY = Math.round(DOOR_PX * 0.8)
  ctx.fillStyle = rgb(NIGHT_CEILING)
  ctx.fillRect(x, 0, w, 22)
  ctx.fillStyle = rgb(NIGHT_STRIP)
  ctx.fillRect(x, 16, w, 8)
  const fall = ctx.createLinearGradient(0, 24, 0, floorY)
  fall.addColorStop(0, rgb(NIGHT_TOP))
  fall.addColorStop(1, rgb(NIGHT_LOW))
  ctx.fillStyle = fall
  ctx.fillRect(x, 24, w, floorY - 24)
  // Polished lobby floor: darker, catching a little of the ceiling light.
  const floor = ctx.createLinearGradient(0, floorY, 0, DOOR_PX)
  floor.addColorStop(0, rgb(NIGHT_DESK_EDGE))
  floor.addColorStop(1, rgb(NIGHT_DESK))
  ctx.fillStyle = floor
  ctx.fillRect(x, floorY, w, DOOR_PX - floorY)
}

/**
 * Pair of glass entrance doors (map and, at night, its own glow mask): metal frame and
 * pull handles; dark glass by day, a lit lobby behind the glass at night.
 */
export function entranceDoorTexture(night: boolean): THREE.Texture {
  return canvasTexture(`entrance-doors:${night}`, DOOR_PX, DOOR_PX, (ctx) => {
    ctx.fillStyle = night ? MULLION_NIGHT : MULLION_DAY
    ctx.fillRect(0, 0, DOOR_PX, DOOR_PX)
    const leafW = (DOOR_PX - DOOR_FRAME * 3) / 2
    for (const leaf of [0, 1]) {
      const x = DOOR_FRAME + leaf * (leafW + DOOR_FRAME)
      if (night) {
        drawLobby(ctx, x, leafW)
      } else {
        ctx.fillStyle = '#2f4458'
        ctx.fillRect(x, DOOR_FRAME, leafW, DOOR_PX - DOOR_FRAME * 2)
        const sheen = ctx.createLinearGradient(0, DOOR_FRAME, 0, 60)
        sheen.addColorStop(0, 'rgba(255,255,255,0.2)')
        sheen.addColorStop(1, 'rgba(255,255,255,0)')
        ctx.fillStyle = sheen
        ctx.fillRect(x, DOOR_FRAME, leafW, 50)
      }
      // Pull handle next to the meeting stiles.
      const hx = leaf === 0 ? x + leafW - 16 : x + 10
      ctx.fillStyle = night ? '#3a4048' : '#e5e9ec'
      ctx.fillRect(hx, DOOR_PX / 2 - DOOR_HANDLE_H / 2, 6, DOOR_HANDLE_H)
    }
    if (night) {
      drawNightGlass(ctx, DOOR_PX, DOOR_PX)
    }
    // Top and bottom rails over the lobby fill.
    ctx.fillStyle = night ? MULLION_NIGHT : MULLION_DAY
    ctx.fillRect(0, 0, DOOR_PX, DOOR_FRAME)
    ctx.fillRect(0, DOOR_PX - DOOR_FRAME, DOOR_PX, DOOR_FRAME)
  })
}

const SIGN_FONT = '"Pretendard", "Apple SD Gothic Neo", "Noto Sans KR", system-ui, sans-serif'

/** Rooftop "ORCA" sign: black board, gold frame, white letters (also its own glow mask). */
export function roofSignTexture(): THREE.Texture {
  return canvasTexture('roof-sign', 1024, 256, (ctx) => {
    ctx.fillStyle = '#d4a24c'
    ctx.fillRect(0, 0, 1024, 256)
    ctx.fillStyle = '#0b0b0d'
    ctx.fillRect(14, 14, 996, 228)
    ctx.strokeStyle = 'rgba(212,162,76,0.55)'
    ctx.lineWidth = 3
    ctx.strokeRect(28, 28, 968, 200)
    ctx.fillStyle = '#ffffff'
    ctx.font = `900 172px ${SIGN_FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    // Why: letter spacing via per-glyph placement; canvas letterSpacing is not everywhere yet.
    const letters = ['O', 'R', 'C', 'A']
    const step = 190
    letters.forEach((ch, i) => {
      ctx.fillText(ch, 512 + (i - (letters.length - 1) / 2) * step, 136)
    })
  })
}
