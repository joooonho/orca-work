import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import type * as THREE from 'three'
import {
  FLOOR_DEPTH,
  FLOOR_HEIGHT,
  FLOOR_WIDTH
} from '../../../../shared/agent-world-office-layout'
import type { WorldFloor } from '../../../../shared/agent-world-model'
import { Block } from './OfficeFurniture'
import { FACADE_BAND, FACADE_BAND_NIGHT, FACADE_BASE_BAND_H, FloorShell } from './OfficeFloorShell'
import { FloorSignboard, SIGN_DEPTH, SIGN_WIDTH, signColor } from './FloorSignboard'
import {
  facadeAlert,
  FLOOR_LIFT,
  isDragClick,
  type FloorAttention,
  type FloorMode
} from './world-floor-nav'
import { floorDisplayLabel } from './world-floor-label'
import { InstancedBoxes, type DecorBox } from './world-decor'
import { StaticBatch } from './world-static-batch'
import { woodTexture } from './office-textures'
import { roofSignTexture } from './facade-textures'

/** Live per-floor lift so agents and link lines ride along with a sliding floor. */
export type FloorLifts = Map<number, number>

const SETTLE_RATE = 9
/** Sign sits on the front face just inside the east corner post (beacon is front-west). */
const FLOOR_SIGN_X = FLOOR_WIDTH / 2 - 0.45 - SIGN_WIDTH / 2
// Why: just proud of the base band (+0.13) so stacked signs line up flush, not stepped.
const FLOOR_SIGN_Z = FLOOR_DEPTH / 2 + 0.16 + SIGN_DEPTH
const HOVER_PULL = 0.7

/** Exponential approach on wall-clock time: lands in ~0.5s even at a few fps. */
function approach(current: number, target: number, dt: number): number {
  const next = current + (target - current) * (1 - Math.exp(-dt * SETTLE_RATE))
  return Math.abs(target - next) < 0.005 ? target : next
}

type FloorStageProps = {
  floor: WorldFloor
  mode: FloorMode
  overview: boolean
  night: boolean
  lifts: FloorLifts
  status?: FloorAttention
  onPick: (floor: number) => void
  interior: React.ReactNode
}

/**
 * One storey of the building. Upper floors slide up and vanish, lower floors
 * close their facade upward from the slab — no fading, so the building always
 * reads as solid.
 */
export function FloorStage({
  floor,
  mode,
  overview,
  night,
  lifts,
  status,
  onPick,
  interior
}: FloorStageProps): React.JSX.Element {
  const group = useRef<THREE.Group>(null)
  const facade = useRef<THREE.Group>(null)
  const [hovered, setHovered] = useState(false)
  const anim = useRef({
    lift: mode === 'lifted' ? FLOOR_LIFT : 0,
    close: 1,
    pull: 0
  })
  const lastMode = useRef(mode)
  const lastTime = useRef<number | null>(null)
  useFrame(() => {
    const now = performance.now() / 1000
    const dt = lastTime.current === null ? 0 : Math.min(now - lastTime.current, 1)
    lastTime.current = now
    const a = anim.current
    if (lastMode.current !== mode) {
      // Why: a floor that was just open closes its walls up from the slab instead of popping shut.
      if (mode === 'closed' && lastMode.current === 'open') {
        a.close = 0.05
      }
      lastMode.current = mode
    }
    a.lift = approach(a.lift, mode === 'lifted' ? FLOOR_LIFT : 0, dt)
    a.close = approach(a.close, 1, dt)
    a.pull = approach(a.pull, overview && hovered ? HOVER_PULL : 0, dt)
    lifts.set(floor.index, a.lift)
    const node = group.current
    if (node) {
      node.position.set(0, floor.index * FLOOR_HEIGHT + a.lift, a.pull)
      node.visible = !(mode === 'lifted' && a.lift >= FLOOR_LIFT)
    }
    if (facade.current) {
      facade.current.scale.y = a.close
    }
  })

  // Why: only the exterior overview treats a storey as a floor button. Inside a floor the
  // closed storeys below and lifted ones above used to catch stray clicks (and camera drags)
  // and teleport the user; there, floor changes go through the left floor UI only.
  const pickable = overview
  useEffect(() => {
    if (!pickable) {
      setHovered(false)
    }
  }, [pickable])
  const pick = (event: ThreeEvent<MouseEvent>): void => {
    event.stopPropagation()
    if (isDragClick(event.delta)) {
      return
    }
    onPick(floor.index)
  }

  return (
    <group ref={group}>
      {mode === 'open' ? (
        <StaticBatch>{interior}</StaticBatch>
      ) : (
        <group
          onClick={pickable ? pick : undefined}
          onPointerOver={(event) => {
            if (!pickable) {
              return
            }
            event.stopPropagation()
            setHovered(true)
            document.body.style.cursor = 'pointer'
          }}
          onPointerOut={() => {
            if (!pickable) {
              return
            }
            setHovered(false)
            document.body.style.cursor = ''
          }}
        >
          <group ref={facade}>
            <StaticBatch>
              <FloorShell
                night={night}
                working={
                  floor.active
                    ? (status?.working ?? 0) + (status?.waiting ?? 0) + (status?.blocked ?? 0)
                    : 0
                }
                alert={facadeAlert(status)}
                entrance={floor.index === 0}
              />
            </StaticBatch>
          </group>
          {/* Why: a neutral base band per storey; Work colour stays on the signboard and UI. */}
          <Block
            size={[FLOOR_WIDTH + 0.26, FACADE_BASE_BAND_H, FLOOR_DEPTH + 0.26]}
            position={[0, 0, 0]}
            color={night ? FACADE_BAND_NIGHT : FACADE_BAND}
            emissive={overview && hovered ? (night ? '#4b5058' : FACADE_BAND) : undefined}
            shadow={false}
          />
          {overview ? (
            // Why: a compact tenant sign flush on the front-east of each storey: readable from
            // the default exterior camera without covering the facade or stepping out per floor.
            <group position={[FLOOR_SIGN_X, 0, FLOOR_SIGN_Z]}>
              <FloorSignboard
                floorNo={floor.index + 1}
                name={floorDisplayLabel(floor)}
                color={signColor(floor.index, floor.color)}
                state={hovered ? 'hot' : floor.active ? 'lit' : 'dim'}
                night={night}
              />
            </group>
          ) : null}
        </group>
      )}
    </group>
  )
}

const DECK_TOP = 0.23
const PARAPET_TOP = 0.75

/** Two planter beds with shrubs on the roof deck (one instanced draw). */
const ROOF_GARDEN: DecorBox[] = [-7, 4].flatMap((x, bed): DecorBox[] => [
  { p: [x, DECK_TOP + 0.225, 0.5], s: [5.5, 0.45, 2.2], c: '#8d9196' },
  { p: [x, DECK_TOP + 0.43, 0.5], s: [5.2, 0.1, 1.9], c: '#4f7d3b' },
  ...[-1.6, 0, 1.6].map(
    (dx, i): DecorBox => ({
      p: [x + dx, DECK_TOP + 0.72, 0.5 + (i % 2 === 0 ? -0.3 : 0.3)],
      s: [0.8, 0.6 + ((bed + i) % 2) * 0.25, 0.8],
      c: (bed + i) % 2 === 0 ? '#3f7a3a' : '#5c9a46'
    })
  )
])

const SIGN_W = 9
const SIGN_H = SIGN_W / 4
const SIGN_Z = FLOOR_DEPTH / 2 - 0.5
const SIGN_BOTTOM = PARAPET_TOP + 0.35

/** "ORCA" sign on the roof's front edge: black board, gold frame, glowing at night. */
function RoofSign({ night }: { night: boolean }): React.JSX.Element {
  const map = useMemo(() => roofSignTexture(), [])
  const y = SIGN_BOTTOM + SIGN_H / 2
  return (
    <group position={[0, 0, SIGN_Z]}>
      {[-1, 1].map((side) => (
        <Block
          key={side}
          size={[0.15, SIGN_BOTTOM - 0.15, 0.15]}
          position={[side * SIGN_W * 0.38, (SIGN_BOTTOM + 0.15) / 2, -0.1]}
          color="#3a3f46"
          metalness={0.4}
        />
      ))}
      <Block size={[SIGN_W + 0.2, SIGN_H + 0.2, 0.18]} position={[0, y, -0.1]} color="#0b0b0d" />
      <mesh position={[0, y, 0.001]}>
        <planeGeometry args={[SIGN_W, SIGN_H]} />
        <meshStandardMaterial
          map={map}
          emissiveMap={map}
          emissive="#ffffff"
          emissiveIntensity={night ? 1 : 0.06}
          roughness={0.45}
        />
      </mesh>
    </group>
  )
}

/** Roof shown only on the closed overview building: deck, garden, ORCA sign, night LED edge. */
export function BuildingRoof({
  floors,
  night
}: {
  floors: number
  night: boolean
}): React.JSX.Element {
  const wood = useMemo(() => woodTexture(), [])
  // Why: the parapet continues the storey bands, which go dark graphite at night.
  const band = night ? FACADE_BAND_NIGHT : FACADE_BAND
  const ledX = FLOOR_WIDTH + 0.3
  const ledZ = FLOOR_DEPTH + 0.3
  return (
    <group position={[0, floors * FLOOR_HEIGHT, 0]}>
      <StaticBatch>
        {/* Why: reaches down to the top storey's top band so no gap shows under the roof. */}
        <Block
          size={[FLOOR_WIDTH + 0.3, 0.45, FLOOR_DEPTH + 0.3]}
          position={[0, -0.075, 0]}
          color={night ? '#5d626a' : '#bdb7ad'}
        />
        {[-1, 1].map((side) => (
          <Block
            key={`x${side}`}
            size={[FLOOR_WIDTH + 0.3, 0.6, 0.2]}
            position={[0, 0.45, (side * (FLOOR_DEPTH + 0.1)) / 2]}
            color={band}
          />
        ))}
        {[-1, 1].map((side) => (
          <Block
            key={`z${side}`}
            size={[0.2, 0.6, FLOOR_DEPTH + 0.3]}
            position={[(side * (FLOOR_WIDTH + 0.1)) / 2, 0.45, 0]}
            color={band}
          />
        ))}
        <Block size={[4, 1.6, 3]} position={[-11, 0.95, -5]} color="#9aa3ad" metalness={0.4} />
        <Block size={[2.4, 1, 2.4]} position={[6, 0.65, -6]} color="#aeb6bf" metalness={0.5} />
        <Block size={[2.4, 1, 2.4]} position={[9.5, 0.65, -6]} color="#aeb6bf" metalness={0.5} />
        <Block size={[3.2, 2.2, 3]} position={[11, 1.25, 4.5]} color="#d8d3ca" />
        <Block size={[1.2, 1.8, 0.08]} position={[11, 1.05, 6.02]} color="#5b6470" />
        {night
          ? [-1, 1].flatMap((side) => [
              <Block
                key={`ledx${side}`}
                size={[ledX, 0.05, 0.06]}
                position={[0, PARAPET_TOP + 0.025, (side * (ledZ - 0.06)) / 2]}
                color="#ffffff"
                emissive="#ffffff"
                shadow={false}
              />,
              <Block
                key={`ledz${side}`}
                size={[0.06, 0.05, ledZ]}
                position={[(side * (ledX - 0.06)) / 2, PARAPET_TOP + 0.025, 0]}
                color="#ffffff"
                emissive="#ffffff"
                shadow={false}
              />
            ])
          : null}
      </StaticBatch>
      {/* Why: a wooden deck and garden beds read as a staff rooftop rather than plant equipment. */}
      <mesh position={[-1, DECK_TOP - 0.04, 2.25]} receiveShadow>
        <boxGeometry args={[20, 0.08, 10.5]} />
        <meshStandardMaterial map={wood} roughness={0.7} />
      </mesh>
      <InstancedBoxes boxes={ROOF_GARDEN} shadow />
      <RoofSign night={night} />
    </group>
  )
}
