import {
  createDefaultSkinManifest,
  type DesktopPetSkinManifest,
  type DesktopPetState,
  type ResolvedDesktopPetSkin
} from './desktop-pet-skin'

/**
 * Bundled sample skin: an original blocky pixel-art GT coupe inspired by the
 * long-hood / fastback silhouette of a modern British grand tourer. Hand-drawn
 * as SVG rects — no photos, logos or trademarks. Faces right; the pet flips it
 * when driving left.
 */
export const DB12_SKIN_ID = 'db12-fan'

const W = 40 // frame width in pixel units
const H = 24 // frame height in pixel units
const PX = 2 // svg units per pixel -> 80x48 frame

const C = {
  paint: '#1f4d36', // british racing green
  paintHi: '#2f6e4d',
  paintLo: '#143424',
  glass: '#7fa6b8',
  glassDark: '#3d5560',
  grille: '#111417',
  tyre: '#16181a',
  rim: '#3a3f44',
  rimHi: '#6b7178',
  light: '#fff6c8',
  lightOff: '#6d6a5c',
  tail: '#c0392b',
  puff: '#c9ccd1',
  zz: '#9fb4ff'
}

type Frame = {
  wheel: number // 0..3 spoke rotation
  lights: 'on' | 'off' | 'flash'
  dy: number // vertical offset (negative = up)
  puff: number // 0 = none, 1..2 exhaust puff size
  zz: number // 0 = none, 1..2
  confetti: number // 0 = none, 1..3
  blink: boolean // roof working light
}

const BASE: Frame = {
  wheel: 0,
  lights: 'on',
  dy: 0,
  puff: 0,
  zz: 0,
  confetti: 0,
  blink: false
}

function rect(x: number, y: number, w: number, h: number, fill: string, ox: number): string {
  return `<rect x="${(x + ox) * PX}" y="${y * PX}" width="${w * PX}" height="${h * PX}" fill="${fill}"/>`
}

function wheel(cx: number, cy: number, phase: number, ox: number): string {
  const parts = [rect(cx - 3, cy - 3, 6, 6, C.tyre, ox), rect(cx - 2, cy - 2, 4, 4, C.rim, ox)]
  // A 2px spoke that rotates through 4 positions.
  const spokes: [number, number][][] = [
    [
      [-1, -2],
      [0, 1]
    ],
    [
      [1, -2],
      [-2, 1]
    ],
    [
      [-2, -1],
      [1, 0]
    ],
    [
      [-2, -2],
      [1, 1]
    ]
  ]
  for (const [dx, dy] of spokes[phase % 4]) {
    parts.push(rect(cx + dx, cy + dy, 1, 1, C.rimHi, ox))
  }
  return parts.join('')
}

function car(f: Frame, ox: number): string {
  const y = (v: number): number => v + f.dy
  const out: string[] = []
  const r = (x: number, yy: number, w: number, h: number, fill: string): void => {
    out.push(rect(x, y(yy), w, h, fill, ox))
  }
  // Body: long hood to the right, short rear deck on the left.
  r(3, 14, 34, 5, C.paint) // lower body
  r(2, 15, 1, 3, C.paintLo) // rear bumper edge
  r(37, 15, 1, 3, C.paintLo) // front bumper edge
  r(5, 12, 32, 2, C.paint) // beltline under the cabin
  r(22, 12, 15, 2, C.paint) // long hood
  r(24, 12, 12, 1, C.paintHi) // hood highlight
  r(5, 12, 6, 2, C.paint) // rear deck
  // Low fastback cabin
  r(9, 10, 13, 2, C.paint)
  r(11, 8, 9, 2, C.paint)
  r(12, 9, 3, 2, C.glassDark) // rear quarter glass
  r(15, 9, 5, 2, C.glass) // side glass
  r(20, 10, 2, 2, C.glass) // windscreen rake
  r(11, 8, 9, 1, C.paintHi) // roofline highlight
  // Side sill / shoulder line
  r(4, 16, 32, 1, C.paintHi)
  r(4, 18, 32, 1, C.paintLo)
  // Big grille at the nose
  r(35, 15, 3, 3, C.grille)
  // Headlight + tail light
  const headlight = f.lights === 'off' ? C.lightOff : C.light
  r(35, 13, 2, 1, headlight)
  r(3, 13, 2, 1, f.lights === 'off' ? '#5a2b26' : C.tail)
  if (f.lights === 'flash') {
    // Beam flare ahead of the car.
    r(38, 12, 2, 1, C.light)
    r(38, 14, 2, 1, C.light)
    r(39, 13, 1, 1, C.light)
  }
  if (f.blink) {
    r(15, 7, 2, 1, '#f5b041')
  }
  // Dark wheels
  out.push(wheel(9, y(19), f.wheel, ox))
  out.push(wheel(30, y(19), f.wheel, ox))
  // Exhaust puffs (left / rear)
  if (f.puff > 0) {
    const s = f.puff
    out.push(rect(1 - s, 17 - s, s + 1, s + 1, C.puff, ox))
    if (s > 1) {
      out.push(rect(0, 14, 1, 1, C.puff, ox))
    }
  }
  if (f.zz > 0) {
    // Pixel "Z" glyphs drifting up from the cabin.
    const z = (zx: number, zy: number): void => {
      out.push(rect(zx, zy, 4, 1, C.zz, ox))
      out.push(rect(zx + 2, zy + 1, 1, 1, C.zz, ox))
      out.push(rect(zx + 1, zy + 2, 1, 1, C.zz, ox))
      out.push(rect(zx, zy + 3, 4, 1, C.zz, ox))
    }
    z(21, 4 - f.zz)
    if (f.zz > 1) {
      z(27, 0)
    }
  }
  if (f.confetti > 0) {
    const colors = ['#e74c3c', '#f1c40f', '#3498db', '#2ecc71', '#9b59b6']
    const seeds = [
      [6, 3],
      [14, 1],
      [26, 2],
      [33, 4],
      [20, 5],
      [10, 6]
    ]
    seeds.forEach(([cx, cy], i) => {
      out.push(rect(cx + ((i + f.confetti) % 3) - 1, cy + f.confetti, 1, 1, colors[i % 5], ox))
    })
  }
  return out.join('')
}

const FRAMES: Record<DesktopPetState, Partial<Frame>[]> = {
  idle: [{}, { dy: -1 }],
  walking: [{ wheel: 0 }, { wheel: 1 }, { wheel: 2 }, { wheel: 3 }],
  working: [
    { wheel: 0, puff: 1, blink: true },
    { wheel: 1, puff: 2 },
    { wheel: 2, puff: 1, blink: true },
    { wheel: 3, puff: 0 }
  ],
  attention: [{ lights: 'flash' }, { lights: 'off', dy: -2 }],
  celebrate: [
    { dy: 0, confetti: 1 },
    { dy: -3, confetti: 2 },
    { dy: -1, confetti: 3 }
  ],
  sleeping: [
    { lights: 'off', zz: 1 },
    { lights: 'off', zz: 2 }
  ]
}

/** Horizontal sprite-sheet SVG for one state. */
export function db12SpriteSheetSvg(state: DesktopPetState): string {
  const frames = FRAMES[state]
  const body = frames
    .map((partial, i) => car({ ...BASE, ...partial, dy: (partial.dy ?? 0) + 2 }, i * W))
    .join('')
  const width = W * frames.length * PX
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${H * PX}" viewBox="0 0 ${width} ${H * PX}" shape-rendering="crispEdges">${body}</svg>`
}

export function db12FrameCount(state: DesktopPetState): number {
  return FRAMES[state].length
}

export function db12SkinManifest(): DesktopPetSkinManifest {
  const m = createDefaultSkinManifest(DB12_SKIN_ID, 'DB12 (fan skin)')
  m.scale = 1.25
  m.flipOnDirection = true
  m.speed = 70
  const fps: Record<DesktopPetState, number> = {
    idle: 2,
    walking: 10,
    working: 10,
    attention: 4,
    celebrate: 6,
    sleeping: 1
  }
  for (const state of Object.keys(FRAMES) as DesktopPetState[]) {
    m.states[state] = {
      ...m.states[state],
      image: `${state}.svg`,
      frames: FRAMES[state].length,
      fps: fps[state]
    }
  }
  // Drive along the bottom while working; flash + bounce in place; park to sleep.
  m.states.walking.movement = 'walk'
  m.states.working.movement = 'walk'
  m.states.working.effect = 'none'
  m.states.attention.movement = 'stay'
  m.states.attention.effect = 'bounce'
  m.states.celebrate.movement = 'stay'
  m.states.celebrate.effect = 'none'
  m.states.sleeping.movement = 'stay'
  m.states.idle.movement = 'stay'
  m.states.idle.effect = 'none'
  return m
}

export function resolvedDb12Skin(): ResolvedDesktopPetSkin {
  const assets: Record<string, string> = {}
  for (const state of Object.keys(FRAMES) as DesktopPetState[]) {
    assets[`${state}.svg`] =
      `data:image/svg+xml;charset=utf-8,${encodeURIComponent(db12SpriteSheetSvg(state))}`
  }
  return { manifest: db12SkinManifest(), assets }
}
