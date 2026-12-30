import { useMemo } from 'react'
import * as THREE from 'three'
import { FLOOR_HEIGHT } from '../../../../shared/agent-world-office-layout'

const TEX_W = 1024
const TEX_H = 208
/** Why: well under the 2.8 glass height, so the storey's facade stays the main read. */
export const SIGN_HEIGHT = 1.2
export const SIGN_WIDTH = (SIGN_HEIGHT * TEX_W) / TEX_H
/** Board depth: kept shallow so stacked storeys don't step out like a ladder. */
export const SIGN_DEPTH = 0.12
const FONT = '"Pretendard", "Apple SD Gothic Neo", "Noto Sans KR", system-ui, sans-serif'

// Why: a floor without a Work color still gets a distinct accent stripe.
const PALETTE = [
  '#e11d48',
  '#2563eb',
  '#059669',
  '#d97706',
  '#7c3aed',
  '#0891b2',
  '#db2777',
  '#65a30d'
]

export type SignState = 'lit' | 'dim' | 'hot'

/** Clips text to a pixel width with an ellipsis. */
function fitText(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) {
    return text
  }
  let lo = 0
  let hi = text.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (ctx.measureText(`${text.slice(0, mid)}…`).width <= max) {
      lo = mid
    } else {
      hi = mid - 1
    }
  }
  return `${text.slice(0, lo).trimEnd()}…`
}

function shade(hex: string, k: number): string {
  const c = new THREE.Color(hex).multiplyScalar(k)
  return `#${c.getHexString()}`
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/** Name font range (px on the 208px-tall canvas); below the minimum it ellipsizes. */
const NAME_PX_MAX = 94
const NAME_PX_MIN = 62
const BOARD = '#1c2026'
const BOARD_EDGE = '#4b525c'
const BOARD_EDGE_DIM = '#363c44'

/**
 * Charcoal tenant sign: Work colour only as a thin stripe on the left (and as the edge
 * when hovered); white floor number and name. The same canvas is the night glow mask,
 * so only the letters and the stripe light up.
 */
function drawSign(
  ctx: CanvasRenderingContext2D,
  floorNo: number,
  name: string,
  color: string,
  state: SignState
): void {
  const lit = state !== 'dim'
  const hot = state === 'hot'
  ctx.fillStyle = hot ? color : lit ? BOARD_EDGE : BOARD_EDGE_DIM
  roundRect(ctx, 0, 0, TEX_W, TEX_H, 22)
  ctx.fill()
  const edge = hot ? 12 : 6
  ctx.fillStyle = BOARD
  roundRect(ctx, edge, edge, TEX_W - edge * 2, TEX_H - edge * 2, 22 - edge / 2)
  ctx.fill()
  // Work colour accent stripe.
  ctx.fillStyle = lit ? color : shade(color, 0.5)
  roundRect(ctx, 28, 30, 18, TEX_H - 60, 6)
  ctx.fill()
  // Floor number.
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.font = `900 104px ${FONT}`
  const noX = 74
  const floorLabel = `${floorNo}F`
  ctx.fillStyle = lit ? '#ffffff' : '#a3abb5'
  ctx.fillText(floorLabel, noX, TEX_H / 2 + 4)
  const divX = noX + ctx.measureText(floorLabel).width + 30
  ctx.fillStyle = lit ? '#59616b' : '#3b414a'
  ctx.fillRect(divX, 44, 4, TEX_H - 88)
  // Work name: shrink long names to fit before falling back to an ellipsis.
  const x0 = divX + 34
  const maxW = TEX_W - x0 - 40
  let size = NAME_PX_MAX
  ctx.font = `700 ${size}px ${FONT}`
  while (size > NAME_PX_MIN && ctx.measureText(name).width > maxW) {
    size -= 4
    ctx.font = `700 ${size}px ${FONT}`
  }
  ctx.fillStyle = lit ? '#eef1f4' : '#8d959f'
  ctx.fillText(fitText(ctx, name, maxW), x0, TEX_H / 2 + 4)
}

const cache = new Map<string, THREE.CanvasTexture>()
/** 16 floors × 3 states, with room for renames; older entries are disposed (LRU). */
export const SIGN_CACHE_MAX = 64

/** Cached canvas texture per (floor, name, color, state): drawn once, reused every render. */
export function signTexture(
  floorNo: number,
  name: string,
  color: string,
  state: SignState
): THREE.CanvasTexture {
  const key = `${floorNo}|${name}|${color}|${state}`
  const hit = cache.get(key)
  if (hit) {
    // Why: Map keeps insertion order; re-inserting marks the entry most recently used.
    cache.delete(key)
    cache.set(key, hit)
    return hit
  }
  const canvas = document.createElement('canvas')
  canvas.width = TEX_W
  canvas.height = TEX_H
  const ctx = canvas.getContext('2d')!
  drawSign(ctx, floorNo, name, color, state)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  cache.set(key, tex)
  // Why: renamed Works / changing labels would otherwise pile up 850KB canvases + GPU textures.
  while (cache.size > SIGN_CACHE_MAX) {
    const oldest = cache.keys().next().value as string
    cache.get(oldest)?.dispose()
    cache.delete(oldest)
  }
  return tex
}

export function clearSignTextureCache(): void {
  for (const tex of cache.values()) {
    tex.dispose()
  }
  cache.clear()
}

export function signCacheSize(): number {
  return cache.size
}

export function signColor(index: number, color: string | null): string {
  return color ?? PALETTE[index % PALETTE.length]
}

/** Self-glow per state: faint by day so the sign stays readable, letters glow at night. */
function signGlow(state: SignState, night: boolean): number {
  if (night) {
    return state === 'hot' ? 1.25 : state === 'lit' ? 0.95 : 0.55
  }
  return state === 'hot' ? 0.6 : state === 'lit' ? 0.22 : 0.08
}

/**
 * Compact tenant sign flush on the facade: charcoal board, white floor number and Work
 * name, Work colour only on a thin stripe (and the edge on hover). Lit by the scene like
 * the building; at night only the letters and stripe glow.
 */
export function FloorSignboard({
  floorNo,
  name,
  color,
  state,
  night = false
}: {
  floorNo: number
  name: string
  color: string
  state: SignState
  night?: boolean
}): React.JSX.Element {
  const map = useMemo(() => signTexture(floorNo, name, color, state), [floorNo, name, color, state])
  const y = FLOOR_HEIGHT / 2
  return (
    <group position={[0, y, 0]}>
      {/* Backing box so the board has a little metal depth. */}
      <mesh position={[0, 0, -SIGN_DEPTH / 2 - 0.005]}>
        <boxGeometry args={[SIGN_WIDTH + 0.1, SIGN_HEIGHT + 0.1, SIGN_DEPTH]} />
        <meshStandardMaterial color="#23272e" roughness={0.5} metalness={0.4} />
      </mesh>
      <mesh>
        <planeGeometry args={[SIGN_WIDTH, SIGN_HEIGHT]} />
        <meshStandardMaterial
          map={map}
          emissiveMap={map}
          emissive="#ffffff"
          emissiveIntensity={signGlow(state, night)}
          roughness={0.5}
        />
      </mesh>
    </group>
  )
}
