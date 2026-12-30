import { memo, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Sky, Stars } from '@react-three/drei'
import type * as THREE from 'three'
import { Block } from './OfficeFurniture'
import { InstancedBoxes, NonInteractive } from './world-decor'
import { noBatch, StaticBatch } from './world-static-batch'
import {
  DAY_PALETTE,
  NIGHT_PALETTE,
  neighbourBlocks,
  officeLot,
  streetGrid
} from './world-city-lot'
import { createRandom } from './agent-world-demo'

const ROAD_Z = 21
const ROAD_X = 31

type TreeSpot = { x: number; z: number; s: number; r: number; kind: 'round' | 'cone' }

function ConeTree({ scale }: { scale: number }): React.JSX.Element {
  return (
    <group scale={scale}>
      <Block size={[0.22, 1.2, 0.22]} position={[0, 0.6, 0]} color="#6b4a33" />
      <mesh position={[0, 2.4, 0]} castShadow>
        <coneGeometry args={[1, 2.8, 7]} />
        <meshStandardMaterial color="#3f7a4a" roughness={0.9} flatShading />
      </mesh>
    </group>
  )
}

function Tree({ scale }: { scale: number }): React.JSX.Element {
  return (
    <group scale={scale}>
      <Block size={[0.25, 1.6, 0.25]} position={[0, 0.8, 0]} color="#6b4a33" />
      <mesh position={[0, 2.3, 0]} castShadow>
        <icosahedronGeometry args={[1.1, 1]} />
        <meshStandardMaterial color="#4c8a4a" roughness={0.9} flatShading />
      </mesh>
      <mesh position={[0.4, 2.9, 0.2]} castShadow>
        <icosahedronGeometry args={[0.7, 1]} />
        <meshStandardMaterial color="#5d9c55" roughness={0.9} flatShading />
      </mesh>
    </group>
  )
}

function StreetLamp({ night }: { night: boolean }): React.JSX.Element {
  return (
    <group>
      <Block size={[0.12, 4.2, 0.12]} position={[0, 2.1, 0]} color="#2f3542" metalness={0.6} />
      <Block size={[0.9, 0.08, 0.2]} position={[0.4, 4.2, 0]} color="#2f3542" />
      <Block
        size={[0.4, 0.06, 0.18]}
        position={[0.7, 4.14, 0]}
        color="#fff7d6"
        emissive={night ? '#ffd27a' : '#555555'}
        shadow={false}
      />
    </group>
  )
}

const CAR_COLORS = ['#c0392b', '#f1c40f', '#2c3e50', '#ecf0f1', '#16a085', '#8e44ad']

function Car({ color }: { color: string }): React.JSX.Element {
  return (
    <group>
      <Block
        size={[4.2, 0.7, 1.8]}
        position={[0, 0.55, 0]}
        color={color}
        metalness={0.4}
        roughness={0.35}
      />
      <Block
        size={[2.2, 0.6, 1.6]}
        position={[-0.2, 1.15, 0]}
        color="#1c2733"
        metalness={0.6}
        roughness={0.1}
      />
      {[-1.4, 1.4].map((x) =>
        [-0.85, 0.85].map((z) => (
          <mesh key={`${x}:${z}`} position={[x, 0.32, z]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.32, 0.32, 0.22, 14]} />
            <meshStandardMaterial color="#141414" />
          </mesh>
        ))
      )}
    </group>
  )
}

/** Cars looping along the south avenue; purely decorative city life. */
function Traffic(): React.JSX.Element {
  const cars = useRef<(THREE.Group | null)[]>([])
  useFrame(({ clock }) => {
    cars.current.forEach((car, i) => {
      if (!car) {
        return
      }
      const dir = i % 2 === 0 ? 1 : -1
      const span = 160
      const x = ((((clock.elapsedTime * (7 + i) + i * 37) % span) + span) % span) - span / 2
      car.position.set(dir * x, 0, ROAD_Z + (dir > 0 ? 1.8 : -1.8))
      car.rotation.y = dir > 0 ? 0 : Math.PI
    })
  })
  return (
    <group>
      {CAR_COLORS.map((color, i) => (
        <group key={color} ref={(node) => void (cars.current[i] = node)}>
          <Car color={color} />
        </group>
      ))}
    </group>
  )
}

/** Plinth, entrance steps and canopy at the office's foot (decor only). */
function BuildingBase({ night }: { night: boolean }): React.JSX.Element {
  const stone = night ? '#3c3d42' : '#c4bfb5'
  const trim = night ? '#2e3036' : '#9d988e'
  return (
    <group>
      <Block size={[31.6, 0.32, 21.6]} position={[0, -0.18, 0]} color={stone} shadow={false} />
      <Block size={[32.2, 0.12, 22.2]} position={[0, -0.28, 0]} color={trim} shadow={false} />
      <Block size={[7, 0.12, 1.2]} position={[0, -0.12, 11.4]} color={stone} shadow={false} />
      <Block size={[7.6, 0.12, 1.2]} position={[0, -0.22, 12.4]} color={trim} shadow={false} />
      <Block
        size={[8, 0.18, 2.6]}
        position={[0, 3.1, 11.4]}
        color={night ? '#2b3340' : '#e9ecef'}
      />
    </group>
  )
}

function OfficeSurroundingsImpl({ night }: { night: boolean }): React.JSX.Element {
  const trees = useMemo(() => {
    // Why: deterministic jitter in spacing, size, turn and species keeps rows natural
    // without changing between renders.
    const random = createRandom(7)
    const out: TreeSpot[] = []
    const add = (x: number, z: number): void => {
      out.push({
        x: x + (random() - 0.5) * 2.2,
        z: z + (random() - 0.5) * 1.2,
        s: 0.75 + random() * 0.45,
        r: random() * Math.PI * 2,
        kind: random() < 0.35 ? 'cone' : 'round'
      })
    }
    for (let x = -25; x <= 25; x += 6 + random() * 4) {
      if (Math.abs(x) > 5) {
        add(x, ROAD_Z - 5.6)
      }
    }
    for (let x = -25; x <= 25; x += 6 + random() * 4) {
      add(x, -ROAD_Z + 5.6)
    }
    for (let z = -13; z <= 13; z += 5 + random() * 4) {
      add(ROAD_X - 6.4, z)
    }
    return out
  }, [])
  const pal = night ? NIGHT_PALETTE : DAY_PALETTE
  const streets = useMemo(() => [...streetGrid(pal), ...officeLot(pal, night)], [pal, night])
  const neighbours = useMemo(() => neighbourBlocks(createRandom(42), night), [night])
  return (
    <NonInteractive>
      <StaticBatch>
        {night ? (
          <Stars radius={180} depth={40} count={2500} factor={5} fade speed={0.5} />
        ) : (
          <Sky
            distance={4500}
            sunPosition={[60, 40, 30]}
            turbidity={6}
            rayleigh={1.2}
            mieCoefficient={0.004}
          />
        )}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.34, 0]} receiveShadow>
          <planeGeometry args={[400, 400]} />
          <meshStandardMaterial color={night ? '#1a2419' : '#9cc28a'} roughness={1} />
        </mesh>
        <InstancedBoxes boxes={streets} />
        <InstancedBoxes boxes={neighbours} />
        <BuildingBase night={night} />
        {trees.map((t) => (
          <group key={`${t.x}:${t.z}`} position={[t.x, -0.05, t.z]} rotation={[0, t.r, 0]}>
            {t.kind === 'cone' ? <ConeTree scale={t.s} /> : <Tree scale={t.s} />}
          </group>
        ))}
        {[-20, -8, 8, 20].map((x) => (
          <group key={x} position={[x, -0.05, ROAD_Z - 4.6]}>
            <StreetLamp night={night} />
          </group>
        ))}
        <group userData={noBatch()}>
          <Traffic />
        </group>
      </StaticBatch>
    </NonInteractive>
  )
}

/** Why: the city only depends on day/night; skip it on every scene re-render. */
export const OfficeSurroundings = memo(OfficeSurroundingsImpl)
