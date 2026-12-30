import { memo, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import type * as THREE from 'three'
import {
  CORE_MAX_X,
  CORRIDOR_HALF_WIDTH,
  CORRIDOR_Z,
  FLOOR_DEPTH,
  FLOOR_HEIGHT,
  FLOOR_MAX_X,
  FLOOR_MAX_Z,
  FLOOR_MIN_X,
  FLOOR_MIN_Z,
  FLOOR_WIDTH,
  LOUNGE,
  MEETING_ROOMS
} from '../../../../shared/agent-world-office-layout'
import { Block } from './OfficeFurniture'
import { carpetTexture, woodTexture } from './office-textures'
import { entranceDoorTexture, facadeGlassTexture, facadeGlowTexture } from './facade-textures'
import { facadeLitCount, facadePaneCount } from './facade-lighting'
import { InstancedBoxes, type DecorBox } from './world-decor'
import type { FacadeAlert } from './world-floor-nav'

const WALL = '#ece8e1'
const MULLION = '#3c4552'
const SLAB = '#c9c4bb'

function Finish({
  minX,
  maxX,
  minZ,
  maxZ,
  map,
  color = '#ffffff',
  roughness = 0.85,
  lift = 0.005
}: {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  map?: THREE.Texture
  color?: string
  roughness?: number
  lift?: number
}): React.JSX.Element {
  return (
    <mesh
      rotation={[-Math.PI / 2, 0, 0]}
      position={[(minX + maxX) / 2, lift, (minZ + maxZ) / 2]}
      receiveShadow
    >
      <planeGeometry args={[maxX - minX, maxZ - minZ]} />
      <meshStandardMaterial map={map} color={color} roughness={roughness} />
    </mesh>
  )
}

/** Floor slab plus finishes: carpet open plan, polished corridor, wooden pantry. */
export function FloorFinishes({ slabRef }: { slabRef?: React.Ref<THREE.Mesh> }): React.JSX.Element {
  const carpet = useMemo(() => carpetTexture('#4f5d6e', '#c7d2de', 'open'), [])
  const meetingCarpet = useMemo(() => carpetTexture('#36585b', '#a7c4c2', 'meeting'), [])
  const wood = useMemo(() => woodTexture(), [])
  const corridorMaxZ = CORRIDOR_Z + CORRIDOR_HALF_WIDTH
  return (
    <group>
      <mesh ref={slabRef} position={[0, -0.15, 0]} castShadow receiveShadow>
        <boxGeometry args={[FLOOR_WIDTH, 0.3, FLOOR_DEPTH]} />
        <meshStandardMaterial color={SLAB} roughness={0.7} />
      </mesh>
      <Finish
        minX={CORE_MAX_X}
        maxX={FLOOR_MAX_X}
        minZ={corridorMaxZ}
        maxZ={FLOOR_MAX_Z}
        map={carpet}
      />
      <Finish
        minX={CORE_MAX_X}
        maxX={FLOOR_MAX_X}
        minZ={CORRIDOR_Z - CORRIDOR_HALF_WIDTH}
        maxZ={corridorMaxZ}
        color="#d6d2ca"
        roughness={0.25}
      />
      <Finish
        minX={LOUNGE.minX}
        maxX={LOUNGE.maxX}
        minZ={LOUNGE.minZ}
        maxZ={LOUNGE.maxZ}
        map={wood}
        roughness={0.55}
      />
      {MEETING_ROOMS.map((room) => (
        <Finish
          key={room.id}
          minX={room.minX}
          maxX={room.maxX}
          minZ={room.minZ}
          maxZ={room.maxZ}
          map={meetingCarpet}
        />
      ))}
      <Finish
        minX={FLOOR_MIN_X}
        maxX={CORE_MAX_X}
        minZ={FLOOR_MIN_Z}
        maxZ={FLOOR_MAX_Z}
        color="#b9b5ae"
        roughness={0.6}
      />
    </group>
  )
}

/**
 * Window wall along x (north/south) or z (west/east). `cut` lowers it to a sill
 * so the camera can look in (dollhouse cutaway on the camera-facing sides).
 */
export function WindowWall({
  axis,
  at,
  from,
  to,
  cut,
  night
}: {
  axis: 'x' | 'z'
  at: number
  from: number
  to: number
  cut: boolean
  night: boolean
}): React.JSX.Element {
  const length = to - from
  const mid = (from + to) / 2
  const panes = Math.max(1, Math.round(length / 2.4))
  const height = cut ? 1.05 : FLOOR_HEIGHT
  const place = (along: number, y: number): [number, number, number] =>
    axis === 'x' ? [along, y, at] : [at, y, along]
  const size = (along: number, h: number, thick: number): [number, number, number] =>
    axis === 'x' ? [along, h, thick] : [thick, h, along]
  return (
    <group>
      <Block size={size(length, 0.55, 0.22)} position={place(mid, 0.275)} color={WALL} />
      <mesh position={place(mid, 0.55 + (height - 0.55) / 2)}>
        <boxGeometry args={size(length, height - 0.55, 0.04)} />
        <meshStandardMaterial
          color={night ? '#1a2a3e' : '#bfe0f5'}
          emissive={night ? '#000000' : '#9fcdeb'}
          emissiveIntensity={night ? 0 : 0.35}
          transparent
          opacity={cut ? 0.18 : 0.32}
          roughness={0.05}
          metalness={0.2}
          depthWrite={false}
        />
      </mesh>
      {Array.from({ length: panes + 1 }, (_, i) => (
        <Block
          key={i}
          size={size(0.08, height, 0.12)}
          position={place(from + (length * i) / panes, height / 2)}
          color={MULLION}
          metalness={0.5}
          roughness={0.4}
        />
      ))}
      {!cut ? (
        <Block
          size={size(length, 0.3, 0.24)}
          position={place(mid, FLOOR_HEIGHT - 0.15)}
          color={WALL}
        />
      ) : (
        <Block
          size={size(length, 0.06, 0.16)}
          position={place(mid, height)}
          color={MULLION}
          metalness={0.5}
        />
      )}
    </group>
  )
}

const ALERT_COLORS = { blocked: '#ef4444', waiting: '#f59e0b' } as const

/** Neutral off-white spandrel band at each storey's slab (Work colour stays on signs and UI). */
export const FACADE_BAND = '#e6e2da'
/** Why: at night bands and metal go dark graphite so lit panes stand out against the frame. */
export const FACADE_BAND_NIGHT = '#6b7079'
const FACADE_METAL_NIGHT = '#585e67'
/** Height of that base band, centred on the slab so it also hides the slab edge. */
export const FACADE_BASE_BAND_H = 0.6
const FACADE_METAL = '#cfd5db'
const TOP_BAND_H = 0.18
const GLASS_W = FLOOR_WIDTH - 0.1
const GLASS_D = FLOOR_DEPTH - 0.1
const GLASS_BOTTOM = FACADE_BASE_BAND_H / 2
// Why: the storey above starts its own base band at FLOOR_HEIGHT - 0.3, so glass + top band end there.
const GLASS_TOP = FLOOR_HEIGHT - FACADE_BASE_BAND_H / 2 - TOP_BAND_H
const GLASS_H = GLASS_TOP - GLASS_BOTTOM
const GLASS_Y = (GLASS_TOP + GLASS_BOTTOM) / 2
const LONG_PANES = facadePaneCount(FLOOR_WIDTH)
const SHORT_PANES = facadePaneCount(FLOOR_DEPTH)
const PIN_W = 0.22
const PIN_DEPTH = 0.1
const CORNER_POST = 0.26
const BEACON_SIZE = 0.7

/** Pins on every second mullion (between the corners) along one face. */
function facadePins(panes: number, axis: 'x' | 'z', metal: string): DecorBox[] {
  const length = axis === 'x' ? GLASS_W : GLASS_D
  const out = (axis === 'x' ? GLASS_D : GLASS_W) / 2 + PIN_DEPTH / 2 - 0.02
  const boxes: DecorBox[] = []
  for (let i = 2; i < panes; i += 2) {
    const along = -length / 2 + (length * i) / panes
    for (const side of [-1, 1]) {
      boxes.push(
        axis === 'x'
          ? { p: [along, GLASS_Y, side * out], s: [PIN_W, GLASS_H, PIN_DEPTH], c: metal }
          : { p: [side * out, GLASS_Y, along], s: [PIN_DEPTH, GLASS_H, PIN_W], c: metal }
      )
    }
  }
  return boxes
}

/** Static frame shared by every closed storey: top band, pins and corner posts (one draw). */
function facadeFrame(band: string, metal: string): DecorBox[] {
  return [
    {
      p: [0, GLASS_TOP + TOP_BAND_H / 2, 0],
      s: [GLASS_W + 0.16, TOP_BAND_H, GLASS_D + 0.16],
      c: band
    },
    ...facadePins(LONG_PANES, 'x', metal),
    ...facadePins(SHORT_PANES, 'z', metal),
    ...[-1, 1].flatMap((sx) =>
      [-1, 1].map(
        (sz): DecorBox => ({
          p: [(sx * GLASS_W) / 2, GLASS_Y, (sz * GLASS_D) / 2],
          s: [CORNER_POST, GLASS_H, CORNER_POST],
          c: metal
        })
      )
    )
  ]
}
const FACADE_FRAME_DAY = facadeFrame(FACADE_BAND, FACADE_METAL)
const FACADE_FRAME_NIGHT = facadeFrame(FACADE_BAND_NIGHT, FACADE_METAL_NIGHT)
/** Lit-pane glow: night stays below 1 so a fully lit storey keeps its warm grade under ACES. */
const GLOW_NIGHT = 0.85
const GLOW_DAY = 0.9

/** BoxGeometry face order: +x, -x, +y, -y, +z, -z. */
const FACE_SLOTS = [
  { slot: 0, panes: SHORT_PANES, tone: 'side' },
  { slot: 1, panes: SHORT_PANES, tone: 'side' },
  { slot: 4, panes: LONG_PANES, tone: 'front' },
  { slot: 5, panes: LONG_PANES, tone: 'front' }
] as const

/** Small warning light on the front-west corner (the signboard hangs off front-east). */
function CornerBeacon({ alert }: { alert: 'blocked' | 'waiting' }): React.JSX.Element {
  const material = useRef<THREE.MeshStandardMaterial>(null)
  useFrame(({ clock }) => {
    const m = material.current
    if (m) {
      // Why: a slow pulse reads as "needs attention" without strobing.
      m.emissiveIntensity = 0.5 + 2 * (0.5 + 0.5 * Math.sin(clock.elapsedTime * 3.2))
    }
  })
  const color = ALERT_COLORS[alert]
  return (
    <mesh
      position={[
        -GLASS_W / 2 - BEACON_SIZE / 2 + 0.06,
        GLASS_TOP - BEACON_SIZE / 2,
        GLASS_D / 2 + BEACON_SIZE / 2 - 0.06
      ]}
    >
      <boxGeometry args={[BEACON_SIZE, BEACON_SIZE, BEACON_SIZE]} />
      <meshStandardMaterial
        ref={material}
        color={color}
        emissive={color}
        emissiveIntensity={1.5}
        toneMapped={false}
      />
    </mesh>
  )
}

/** Ground-floor entrance on the front face: white canopy over a pair of glass doors. */
function FacadeEntrance({ night }: { night: boolean }): React.JSX.Element {
  const z = GLASS_D / 2
  const doors = entranceDoorTexture(night)
  return (
    <group>
      <Block
        size={[2.7, 2.6, 0.1]}
        position={[0, 1.28, z + 0.2]}
        color={night ? FACADE_METAL_NIGHT : FACADE_METAL}
      />
      {/* Why: one textured pane for both leaves (frame, handles, lit lobby at night). */}
      <mesh position={[0, 1.2, z + 0.26]}>
        <planeGeometry args={[2.46, 2.4]} />
        <meshStandardMaterial
          map={doors}
          emissiveMap={doors}
          emissive="#ffffff"
          emissiveIntensity={night ? GLOW_NIGHT : 0}
          roughness={0.15}
          metalness={0.1}
        />
      </mesh>
      <Block size={[5.2, 0.14, 1.7]} position={[0, 2.78, z + 0.85]} color="#f4f2ee" />
    </group>
  )
}

/**
 * Closed storey, styled like a real office tower: one row of tall panes per face in a
 * single glass tone, fully lit while any agent works, with trouble
 * shown only by a small corner beacon (red blocked, amber waiting).
 */
function FloorShellImpl({
  night,
  working = 0,
  alert = null,
  entrance = false
}: {
  night: boolean
  working?: number
  alert?: FacadeAlert
  entrance?: boolean
}): React.JSX.Element {
  return (
    <group>
      <mesh position={[0, GLASS_Y, 0]} castShadow receiveShadow>
        <boxGeometry args={[GLASS_W, GLASS_H, GLASS_D]} />
        {FACE_SLOTS.map(({ slot, panes, tone }) => {
          const lit = facadeLitCount(panes, working)
          return (
            <meshStandardMaterial
              key={slot}
              attach={`material-${slot}`}
              map={facadeGlassTexture(panes, lit, night, tone)}
              emissiveMap={facadeGlowTexture(panes, lit, night)}
              emissive="#ffffff"
              emissiveIntensity={night ? GLOW_NIGHT : lit === 0 ? 0 : GLOW_DAY}
              roughness={0.2}
              metalness={0.25}
            />
          )
        })}
        {/* Why: top/bottom sit under the bands; invisible groups skip their draw calls. */}
        <meshBasicMaterial attach="material-2" visible={false} />
        <meshBasicMaterial attach="material-3" visible={false} />
      </mesh>
      <InstancedBoxes
        boxes={night ? FACADE_FRAME_NIGHT : FACADE_FRAME_DAY}
        roughness={0.5}
        shadow
      />
      {entrance ? <FacadeEntrance night={night} /> : null}
      {alert ? <CornerBeacon alert={alert} /> : null}
    </group>
  )
}

/** Why: closed facades only change with night/working/alert, not with every snapshot. */
export const FloorShell = memo(FloorShellImpl)
