import { memo, useMemo } from 'react'
import * as THREE from 'three'
import { RoundedBox } from '@react-three/drei'
import { monitorTexture, type SeatScreen } from './office-textures'
import { DESK_PHONE_OFFSET } from './world-phone-calls'
import {
  batchable,
  roundedBoxGeometry,
  sharedGeometry,
  sharedMaterial,
  UNIT_BOX
} from './world-static-batch'

const screenMaterials = new Map<SeatScreen, THREE.MeshBasicMaterial>()

/** One basic material per monitor screen variant (textures are already cached per variant). */
function screenMaterial(screen: SeatScreen, texture: THREE.Texture): THREE.MeshBasicMaterial {
  let m = screenMaterials.get(screen)
  if (!m || m.map !== texture) {
    // Why: the texture cache is cleared when the world closes; drop the stale material too.
    m?.dispose()
    m = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false })
    screenMaterials.set(screen, m)
  }
  return m
}

/** Low-poly office props. Each prop sits on its own origin at floor level. */

type Vec3 = [number, number, number]

export function Block({
  size,
  position,
  color,
  roughness = 0.7,
  metalness = 0,
  emissive,
  shadow = true
}: {
  size: Vec3
  position: Vec3
  color: string
  roughness?: number
  metalness?: number
  emissive?: string
  shadow?: boolean
}): React.JSX.Element {
  return (
    // Why: one shared unit box scaled to size and one shared material per look, so
    // <StaticBatch> can draw every identical-looking block in a single call.
    <mesh
      position={position}
      scale={size}
      geometry={UNIT_BOX}
      material={sharedMaterial({ color, roughness, metalness, emissive })}
      castShadow={shadow}
      receiveShadow
      userData={batchable()}
      dispose={null}
    />
  )
}

export const OfficeChair = memo(function OfficeChair({
  accent
}: {
  accent: string
}): React.JSX.Element {
  return (
    <group>
      <mesh
        position={[0, 0.05, 0]}
        geometry={sharedGeometry(
          'chair-base',
          () => new THREE.CylinderGeometry(0.28, 0.3, 0.05, 10)
        )}
        material={sharedMaterial({ color: '#2a2a2e', roughness: 0.5, metalness: 0.4 })}
        userData={batchable()}
        dispose={null}
      />
      <Block
        size={[0.05, 0.38, 0.05]}
        position={[0, 0.25, 0]}
        color="#3a3a3f"
        metalness={0.6}
        shadow={false}
      />
      <mesh
        position={[0, 0.46, 0]}
        geometry={roundedBoxGeometry(0.52, 0.09, 0.5, 0.04, 2)}
        material={sharedMaterial({ color: accent, roughness: 0.85 })}
        castShadow
        receiveShadow
        userData={batchable()}
        dispose={null}
      />
      <mesh
        position={[0, 0.8, -0.24]}
        geometry={roundedBoxGeometry(0.5, 0.58, 0.07, 0.04, 2)}
        material={sharedMaterial({ color: '#26262b', roughness: 0.9 })}
        castShadow
        receiveShadow
        userData={batchable()}
        dispose={null}
      />
    </group>
  )
})

/** A desk station in the seat's local frame: chair at origin, desk toward +z. */
export const DeskStation = memo(function DeskStation({
  accent,
  screen
}: {
  accent: string
  screen: SeatScreen
}): React.JSX.Element {
  const texture = useMemo(() => monitorTexture(screen), [screen])
  return (
    <group>
      <OfficeChair accent={accent} />
      <group position={[0, 0, 0.66]}>
        <Block size={[1.5, 0.04, 0.74]} position={[0, 0.74, 0]} color="#f3f1ec" roughness={0.45} />
        <Block
          shadow={false}
          size={[0.04, 0.72, 0.66]}
          position={[-0.72, 0.36, 0]}
          color="#d8d4cc"
        />
        <Block
          shadow={false}
          size={[0.04, 0.72, 0.66]}
          position={[0.72, 0.36, 0]}
          color="#d8d4cc"
        />
        <Block shadow={false} size={[1.4, 0.32, 0.02]} position={[0, 0.5, 0.34]} color="#d8d4cc" />
        {/* Monitor */}
        <group position={[0, 0.76, 0.2]}>
          <Block
            shadow={false}
            size={[0.22, 0.02, 0.16]}
            position={[0, 0.01, 0]}
            color="#1f2227"
            metalness={0.5}
          />
          <Block
            shadow={false}
            size={[0.04, 0.24, 0.03]}
            position={[0, 0.14, 0.03]}
            color="#1f2227"
            metalness={0.5}
          />
          <Block
            shadow={false}
            size={[0.66, 0.42, 0.03]}
            position={[0, 0.44, 0]}
            color="#15171b"
            roughness={0.3}
          />
          <mesh
            position={[0, 0.44, -0.017]}
            rotation={[0, Math.PI, 0]}
            geometry={sharedGeometry('monitor-screen', () => new THREE.PlaneGeometry(0.62, 0.38))}
            material={screenMaterial(screen, texture)}
            // Why: not batched; screens flip with agent state and would rebuild the floor's batches.
            dispose={null}
          />
        </group>
        <Block
          shadow={false}
          size={[0.46, 0.02, 0.15]}
          position={[0, 0.77, -0.12]}
          color="#2b2d33"
        />
        <Block
          shadow={false}
          size={[0.07, 0.02, 0.1]}
          position={[0.34, 0.77, -0.12]}
          color="#2b2d33"
        />
        <DeskPhone />
        <mesh
          position={[-0.55, 0.81, -0.05]}
          geometry={sharedGeometry(
            'desk-cup',
            () => new THREE.CylinderGeometry(0.04, 0.035, 0.1, 10)
          )}
          material={sharedMaterial({ color: accent, roughness: 0.4 })}
          userData={batchable()}
          dispose={null}
        />
      </group>
    </group>
  )
})

/** Desk phone right of the keyboard; RingingPhones draws the ringing handset over it. */
function DeskPhone(): React.JSX.Element {
  // Why: DESK_PHONE_OFFSET is measured from the chair; this group sits 0.66 m ahead of it.
  const { x, y, z } = DESK_PHONE_OFFSET
  return (
    <group position={[x, y, z - 0.66]}>
      <Block shadow={false} size={[0.17, 0.05, 0.13]} position={[0, 0.025, 0]} color="#2b2d33" />
      <Block
        shadow={false}
        size={[0.2, 0.035, 0.06]}
        position={[0, 0.065, -0.02]}
        color="#1b1d22"
      />
      <Block
        shadow={false}
        size={[0.05, 0.005, 0.04]}
        position={[0.04, 0.052, 0.04]}
        color="#9ca3af"
      />
    </group>
  )
}

export function Plant({ scale = 1 }: { scale?: number }): React.JSX.Element {
  return (
    <group scale={scale}>
      <mesh position={[0, 0.22, 0]} castShadow>
        <cylinderGeometry args={[0.22, 0.17, 0.44, 12]} />
        <meshStandardMaterial color="#e8e2d6" roughness={0.6} />
      </mesh>
      {[0, 1, 2, 3, 4].map((i) => (
        <mesh
          key={i}
          position={[Math.cos(i * 1.3) * 0.12, 0.7 + (i % 3) * 0.16, Math.sin(i * 1.3) * 0.12]}
          castShadow
        >
          <icosahedronGeometry args={[0.24 - (i % 3) * 0.03, 0]} />
          <meshStandardMaterial color={i % 2 ? '#4f8a4b' : '#3f7a44'} roughness={0.8} flatShading />
        </mesh>
      ))}
    </group>
  )
}

export function Sofa({ color, width = 2.2 }: { color: string; width?: number }): React.JSX.Element {
  return (
    <group>
      <RoundedBox
        args={[width, 0.42, 0.85]}
        radius={0.08}
        position={[0, 0.26, 0]}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial color={color} roughness={0.95} />
      </RoundedBox>
      <RoundedBox args={[width, 0.55, 0.22]} radius={0.08} position={[0, 0.6, -0.33]} castShadow>
        <meshStandardMaterial color={color} roughness={0.95} />
      </RoundedBox>
      {[-1, 1].map((side) => (
        <RoundedBox
          key={side}
          args={[0.2, 0.55, 0.85]}
          radius={0.07}
          position={[(side * (width - 0.2)) / 2, 0.42, 0]}
          castShadow
        >
          <meshStandardMaterial color={color} roughness={0.95} />
        </RoundedBox>
      ))}
    </group>
  )
}

export function RoundTable({ radius = 0.45 }: { radius?: number }): React.JSX.Element {
  return (
    <group>
      <mesh position={[0, 0.74, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[radius, radius, 0.04, 24]} />
        <meshStandardMaterial color="#f5f2ea" roughness={0.4} />
      </mesh>
      <Block size={[0.06, 0.72, 0.06]} position={[0, 0.36, 0]} color="#2f3136" metalness={0.5} />
      <mesh position={[0, 0.02, 0]}>
        <cylinderGeometry args={[0.25, 0.25, 0.03, 16]} />
        <meshStandardMaterial color="#2f3136" metalness={0.5} />
      </mesh>
    </group>
  )
}

export function MeetingTable({ length = 3.2 }: { length?: number }): React.JSX.Element {
  return (
    <group>
      <RoundedBox
        args={[1.4, 0.06, length]}
        radius={0.03}
        position={[0, 0.74, 0]}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial color="#6b4a33" roughness={0.45} />
      </RoundedBox>
      <Block size={[0.12, 0.7, length - 0.8]} position={[0, 0.36, 0]} color="#2f3136" />
    </group>
  )
}

/** Pantry counter with coffee machine, fridge, and upper cabinets (back at -z). */
export function PantryCounter({ length = 4 }: { length?: number }): React.JSX.Element {
  return (
    <group>
      <Block size={[length, 0.9, 0.65]} position={[0, 0.45, 0]} color="#3b4a5a" />
      <Block
        size={[length + 0.05, 0.05, 0.7]}
        position={[0, 0.92, 0.02]}
        color="#eceae4"
        roughness={0.3}
      />
      <Block size={[length, 0.7, 0.35]} position={[0, 2.1, -0.15]} color="#f0ede6" />
      <Block
        size={[0.45, 0.5, 0.4]}
        position={[length / 2 - 0.6, 1.2, -0.05]}
        color="#1d1f24"
        metalness={0.6}
        roughness={0.3}
      />
      <Block
        size={[0.16, 0.06, 0.04]}
        position={[length / 2 - 0.6, 1.3, 0.16]}
        color="#ef4444"
        emissive="#ef4444"
        shadow={false}
      />
      <Block
        size={[0.8, 2.0, 0.7]}
        position={[-length / 2 - 0.45, 1.0, 0]}
        color="#d9dde2"
        metalness={0.5}
        roughness={0.25}
      />
      {[-0.6, 0, 0.6].map((x) => (
        <mesh key={x} position={[x, 1.0, 0.05]} castShadow>
          <cylinderGeometry args={[0.04, 0.035, 0.1, 10]} />
          <meshStandardMaterial color={x === 0 ? '#f59e0b' : '#f5f5f4'} />
        </mesh>
      ))}
    </group>
  )
}

export function Whiteboard({ width = 2 }: { width?: number }): React.JSX.Element {
  return (
    <group>
      <Block size={[width, 1.1, 0.04]} position={[0, 1.55, 0]} color="#fbfbf9" roughness={0.2} />
      {[0, 1, 2].map((i) => (
        <Block
          key={i}
          size={[width * (0.35 + i * 0.12), 0.04, 0.01]}
          position={[-width * 0.2 + i * 0.05, 1.8 - i * 0.22, 0.025]}
          color={['#2563eb', '#dc2626', '#16a34a'][i]}
          shadow={false}
        />
      ))}
    </group>
  )
}
