import * as THREE from 'three'

/**
 * Procedural canvas textures (no downloaded assets): monitor code screens,
 * carpet noise and skyline windows (facades and the roof sign: `facade-textures.ts`).
 * Cached per kind because every desk, floor, and tower shares them.
 */

const cache = new Map<string, THREE.Texture>()

/** Cached by key; `clearOfficeTextureCache` disposes every texture made here. */
export function canvasTexture(
  key: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
  repeat?: [number, number]
): THREE.Texture {
  const cached = cache.get(key)
  if (cached) {
    return cached
  }
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (ctx) {
    draw(ctx)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  if (repeat) {
    texture.wrapS = THREE.RepeatWrapping
    texture.wrapT = THREE.RepeatWrapping
    texture.repeat.set(repeat[0], repeat[1])
  }
  cache.set(key, texture)
  return texture
}

function seeded(seed: number): () => number {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
}

const CODE_COLORS = ['#7dd3fc', '#f9a8d4', '#fde68a', '#86efac', '#c4b5fd', '#e5e7eb']

/** Monitor content: work, a ✅ just-finished card, a screensaver, or dark. */
export type SeatScreen = 'code' | 'terminal' | 'done' | 'screensaver' | 'off'

/** Just finished: a big green check with a "task complete" summary block. */
function drawDoneScreen(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#0f1a14'
  ctx.fillRect(0, 0, 256, 160)
  ctx.fillStyle = '#22c55e'
  ctx.beginPath()
  ctx.arc(128, 66, 38, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 10
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(108, 67)
  ctx.lineTo(122, 82)
  ctx.lineTo(149, 52)
  ctx.stroke()
  ctx.fillStyle = '#bbf7d0'
  ctx.fillRect(78, 118, 100, 8)
  ctx.fillStyle = '#4ade80'
  ctx.fillRect(98, 134, 60, 5)
}

/** Idle a while: a night-sky screensaver so it reads as "away" rather than working. */
function drawScreensaver(ctx: CanvasRenderingContext2D): void {
  const g = ctx.createLinearGradient(0, 0, 256, 160)
  g.addColorStop(0, '#1e1b4b')
  g.addColorStop(1, '#0c4a6e')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 256, 160)
  const rand = seeded(53)
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = `rgba(255,255,255,${0.3 + rand() * 0.6})`
    ctx.fillRect(rand() * 256, rand() * 160, 2, 2)
  }
  ctx.fillStyle = 'rgba(196,181,253,0.85)'
  ctx.beginPath()
  ctx.arc(176, 58, 22, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#1e1b4b'
  ctx.beginPath()
  ctx.arc(186, 50, 20, 0, Math.PI * 2)
  ctx.fill()
}

export function monitorTexture(variant: SeatScreen): THREE.Texture {
  return canvasTexture(`monitor:${variant}`, 256, 160, (ctx) => {
    if (variant === 'done' || variant === 'screensaver') {
      ;(variant === 'done' ? drawDoneScreen : drawScreensaver)(ctx)
      return
    }
    ctx.fillStyle = variant === 'off' ? '#0b0f14' : variant === 'terminal' ? '#0d1117' : '#1e1e2e'
    ctx.fillRect(0, 0, 256, 160)
    if (variant === 'off') {
      const g = ctx.createLinearGradient(0, 0, 256, 160)
      g.addColorStop(0, 'rgba(255,255,255,0.08)')
      g.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, 256, 160)
      return
    }
    const rand = seeded(variant === 'code' ? 11 : 29)
    if (variant === 'code') {
      ctx.fillStyle = '#181825'
      ctx.fillRect(0, 0, 44, 160)
      ctx.fillStyle = '#313244'
      ctx.fillRect(0, 0, 256, 12)
    }
    for (let line = 0; line < 13; line++) {
      const y = 20 + line * 10.5
      let x = variant === 'code' ? 54 + Math.floor(rand() * 3) * 10 : 8
      const tokens = 2 + Math.floor(rand() * 5)
      for (let t = 0; t < tokens && x < 240; t++) {
        const w = 10 + rand() * 38
        ctx.fillStyle =
          variant === 'terminal'
            ? t === 0
              ? '#4ade80'
              : '#d1d5db'
            : CODE_COLORS[Math.floor(rand() * CODE_COLORS.length)]
        ctx.fillRect(x, y, w, 4)
        x += w + 6
      }
    }
  })
}

export function carpetTexture(base: string, fleck: string, key: string): THREE.Texture {
  return canvasTexture(
    `carpet:${key}`,
    128,
    128,
    (ctx) => {
      ctx.fillStyle = base
      ctx.fillRect(0, 0, 128, 128)
      const rand = seeded(base.length * 97 + fleck.length)
      ctx.fillStyle = fleck
      for (let i = 0; i < 900; i++) {
        ctx.globalAlpha = 0.08 + rand() * 0.12
        ctx.fillRect(rand() * 128, rand() * 128, 1.5, 1.5)
      }
      ctx.globalAlpha = 1
    },
    [8, 8]
  )
}

export function woodTexture(): THREE.Texture {
  return canvasTexture(
    'wood',
    256,
    256,
    (ctx) => {
      ctx.fillStyle = '#b5835a'
      ctx.fillRect(0, 0, 256, 256)
      const rand = seeded(5)
      for (let plank = 0; plank < 8; plank++) {
        const y = plank * 32
        ctx.fillStyle = `hsl(28, ${38 + rand() * 12}%, ${44 + rand() * 10}%)`
        ctx.fillRect(0, y, 256, 31)
        ctx.fillStyle = 'rgba(60,35,20,0.35)'
        ctx.fillRect(0, y + 31, 256, 1)
        ctx.fillRect(Math.floor(rand() * 256), y, 1, 31)
        ctx.strokeStyle = 'rgba(90,55,30,0.15)'
        for (let g = 0; g < 4; g++) {
          ctx.beginPath()
          const gy = y + 4 + rand() * 24
          ctx.moveTo(0, gy)
          ctx.bezierCurveTo(80, gy + 3, 170, gy - 3, 256, gy + 1)
          ctx.stroke()
        }
      }
    },
    [6, 6]
  )
}

export function skylineTexture(night: boolean): THREE.Texture {
  return canvasTexture(
    `skyline:${night}`,
    64,
    128,
    (ctx) => {
      ctx.fillStyle = night ? '#0c1220' : '#7f93a8'
      ctx.fillRect(0, 0, 64, 128)
      const rand = seeded(night ? 3 : 17)
      for (let row = 0; row < 16; row++) {
        for (let col = 0; col < 8; col++) {
          const lit = rand()
          ctx.fillStyle = night
            ? lit > 0.55
              ? `rgba(255, ${200 + Math.floor(rand() * 40)}, 140, ${0.7 + rand() * 0.3})`
              : '#141c2c'
            : lit > 0.8
              ? '#cfe3f2'
              : '#5f7387'
          ctx.fillRect(col * 8 + 1.5, row * 8 + 2, 5, 5)
        }
      }
    },
    [1, 1]
  )
}

export function clearOfficeTextureCache(): void {
  for (const texture of cache.values()) {
    texture.dispose()
  }
  cache.clear()
}
