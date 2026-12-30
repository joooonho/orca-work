import type { DecorBox } from './world-decor'

/** Lot geometry around the 30×20 office: a street grid with the office on the centre block. */
export const BLOCK_X = 70
export const BLOCK_Z = 42
export const ROAD_W = 8
const SIDEWALK = 2.2
const Y = -0.27

export type CityPalette = {
  road: string
  lane: string
  zebra: string
  sidewalk: string
  curb: string
  grass: string
  lot: string
}

export const DAY_PALETTE: CityPalette = {
  road: '#3a3d42',
  lane: '#f2f0e6',
  zebra: '#eceae2',
  sidewalk: '#cfccc4',
  curb: '#b4b0a7',
  grass: '#8db87a',
  lot: '#a7c98f'
}

export const NIGHT_PALETTE: CityPalette = {
  road: '#1f2126',
  lane: '#8a8a80',
  zebra: '#76766e',
  sidewalk: '#3b3d42',
  curb: '#33353a',
  grass: '#22331f',
  lot: '#2a3b26'
}

const RANGE = 2

/** Roads, lane dashes, crosswalks and sidewalks for a (2·RANGE+1)² block grid. */
export function streetGrid(pal: CityPalette): DecorBox[] {
  const out: DecorBox[] = []
  const spanX = BLOCK_X * (RANGE * 2 + 1)
  const spanZ = BLOCK_Z * (RANGE * 2 + 1)
  for (let i = -RANGE; i <= RANGE + 1; i++) {
    const z = (i - 0.5) * BLOCK_Z
    const x = (i - 0.5) * BLOCK_X
    out.push({ p: [0, Y, z], s: [spanX, 0.06, ROAD_W], c: pal.road })
    out.push({ p: [x, Y + 0.005, 0], s: [ROAD_W, 0.06, spanZ], c: pal.road })
  }
  // Lane dashes, skipping intersections.
  for (let i = -RANGE; i <= RANGE + 1; i++) {
    const z = (i - 0.5) * BLOCK_Z
    for (let x = -spanX / 2; x < spanX / 2; x += 5) {
      if (Math.abs(((x + spanX) % BLOCK_X) - BLOCK_X / 2) < ROAD_W / 2 + 3) {
        continue
      }
      out.push({ p: [x, Y + 0.04, z], s: [2.2, 0.02, 0.18], c: pal.lane })
    }
    const x = (i - 0.5) * BLOCK_X
    for (let zz = -spanZ / 2; zz < spanZ / 2; zz += 5) {
      if (Math.abs(((zz + spanZ) % BLOCK_Z) - BLOCK_Z / 2) < ROAD_W / 2 + 3) {
        continue
      }
      out.push({ p: [x, Y + 0.04, zz], s: [0.18, 0.02, 2.2], c: pal.lane })
    }
  }
  // Sidewalk rings + crosswalks around every block.
  for (let bx = -RANGE; bx <= RANGE; bx++) {
    for (let bz = -RANGE; bz <= RANGE; bz++) {
      const cx = bx * BLOCK_X
      const cz = bz * BLOCK_Z
      const w = BLOCK_X - ROAD_W
      const d = BLOCK_Z - ROAD_W
      out.push({ p: [cx, Y + 0.08, cz], s: [w, 0.2, d], c: pal.curb })
      out.push({ p: [cx, Y + 0.1, cz], s: [w - 0.3, 0.2, d - 0.3], c: pal.sidewalk })
      out.push({
        p: [cx, Y + 0.12, cz],
        s: [w - SIDEWALK * 2, 0.2, d - SIDEWALK * 2],
        c: bx === 0 && bz === 0 ? pal.lot : pal.grass
      })
      // Zebra crossings on the south and east approaches of each corner.
      const corner: [number, number] = [cx + BLOCK_X / 2, cz + BLOCK_Z / 2]
      for (let k = -3; k <= 3; k++) {
        out.push({
          p: [corner[0] - ROAD_W / 2 - 1.6, Y + 0.05, corner[1] + k * 1.0],
          s: [2.4, 0.02, 0.5],
          c: pal.zebra
        })
        out.push({
          p: [corner[0] + k * 1.0, Y + 0.05, corner[1] - ROAD_W / 2 - 1.6],
          s: [0.5, 0.02, 2.4],
          c: pal.zebra
        })
      }
    }
  }
  return out
}

const NEIGHBOUR_COLORS = ['#d9cdb8', '#c9d3d9', '#e0d6c8', '#bfc9b8', '#d6c4b4', '#c8c2d4']

/** Low, muted neighbour buildings on the surrounding blocks (not the office block). */
export function neighbourBlocks(random: () => number, night: boolean): DecorBox[] {
  const out: DecorBox[] = []
  for (let bx = -RANGE; bx <= RANGE; bx++) {
    for (let bz = -RANGE; bz <= RANGE; bz++) {
      if (bx === 0 && bz === 0) {
        continue
      }
      const cx = bx * BLOCK_X
      const cz = bz * BLOCK_Z
      const far = Math.max(Math.abs(bx), Math.abs(bz))
      // Why: the default camera looks from +x/+z; blocks on that side stay low so they
      // never wall off the office. Only blocks behind (north/west) and far out rise tall.
      const facing = bx > 0 || bz > 0
      const maxH = facing ? (far > 1 ? 6 : 3) : far > 1 ? 24 : 12
      for (const ox of [-18, 0, 18]) {
        for (const oz of [-8, 8]) {
          if (random() < 0.2) {
            continue
          }
          const h = (facing ? 2.2 : 4) + random() * maxH
          const w = 11 + random() * 4
          const d = 9 + random() * 3
          const base = NEIGHBOUR_COLORS[Math.floor(random() * NEIGHBOUR_COLORS.length)]
          const c = night ? '#3a3f4a' : base
          const x = cx + ox
          const z = cz + oz
          out.push({ p: [x, Y + 0.2 + h / 2, z], s: [w, h, d], c })
          // Roof cap and a small rooftop unit for a tidy silhouette.
          out.push({
            p: [x, Y + 0.2 + h + 0.15, z],
            s: [w + 0.3, 0.3, d + 0.3],
            c: night ? '#2c3038' : '#a8a39a'
          })
          out.push({
            p: [x - w / 4, Y + 0.2 + h + 0.7, z],
            s: [2, 0.8, 1.6],
            c: night ? '#454a54' : '#b9bec4'
          })
          // Window bands.
          for (let y = 2; y < h - 1; y += 3) {
            out.push({
              p: [x, Y + 0.2 + y, z],
              s: [w + 0.04, 0.9, d + 0.04],
              c: night ? (random() < 0.5 ? '#f2d38a' : '#262b35') : '#9fb2c2'
            })
          }
        }
      }
    }
  }
  return out
}

/** Office lot dressing: parking bays west of the building, a plaza path to the entrance. */
export function officeLot(pal: CityPalette, night: boolean): DecorBox[] {
  const out: DecorBox[] = []
  const lot = night ? '#2a2c31' : '#5a5e66'
  out.push({ p: [-23.5, Y + 0.23, 0], s: [7, 0.04, 26], c: lot })
  for (let z = -12; z <= 12; z += 3) {
    out.push({ p: [-23.5, Y + 0.26, z], s: [5.4, 0.02, 0.12], c: pal.lane })
  }
  // Entrance path from the south sidewalk to the lobby door.
  out.push({ p: [0, Y + 0.23, 14], s: [5, 0.04, 6], c: pal.sidewalk })
  return out
}
