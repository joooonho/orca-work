import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import type * as THREE from 'three'
import { CORE_MAX_X, ELEVATOR_DOORS } from '../../../../shared/agent-world-office-layout'
import { Block } from './OfficeFurniture'
import { noBatch } from './world-static-batch'
import { worldNow } from './world-simulation'
import { useWorldSimulation } from './world-simulation-context'

const LEAF_WIDTH = 0.75
const LEAF_TRAVEL = 0.7

/** One elevator: two sliding leaves over a dark cab, driven by riders in the simulation. */
function ElevatorDoor({
  floor,
  door,
  night
}: {
  floor: number
  door: number
  night: boolean
}): React.JSX.Element {
  const sim = useWorldSimulation()
  const left = useRef<THREE.Group>(null)
  const right = useRef<THREE.Group>(null)
  const lamp = useRef<THREE.MeshStandardMaterial>(null)
  useFrame(() => {
    const open = sim ? sim.doorOpenness(floor, door, worldNow()) : 0
    if (left.current) {
      left.current.position.z = -LEAF_WIDTH / 2 - open * LEAF_TRAVEL
    }
    if (right.current) {
      right.current.position.z = LEAF_WIDTH / 2 + open * LEAF_TRAVEL
    }
    if (lamp.current) {
      lamp.current.emissiveIntensity = open > 0 ? 2.2 : 0.6
    }
  })
  return (
    <group position={[CORE_MAX_X + 0.01, 0, ELEVATOR_DOORS[door].z]}>
      <Block size={[0.03, 2.3, 1.5]} position={[0, 1.15, 0]} color="#1c2027" shadow={false} />
      {[left, right].map((ref, i) => (
        <group
          key={i}
          ref={ref}
          userData={noBatch()}
          position={[0.04, 0, (i === 0 ? -1 : 1) * (LEAF_WIDTH / 2)]}
        >
          <Block
            size={[0.05, 2.3, LEAF_WIDTH - 0.01]}
            position={[0, 1.15, 0]}
            color="#8f99a6"
            metalness={0.8}
            roughness={0.25}
          />
        </group>
      ))}
      <mesh position={[0.05, 2.55, 0]}>
        <boxGeometry args={[0.05, 0.12, 0.3]} />
        <meshStandardMaterial
          ref={lamp}
          color="#111111"
          emissive={night ? '#f59e0b' : '#fbbf24'}
          emissiveIntensity={0.6}
        />
      </mesh>
    </group>
  )
}

export function ElevatorDoors({
  floor,
  night
}: {
  floor: number
  night: boolean
}): React.JSX.Element {
  return (
    <>
      {ELEVATOR_DOORS.map((_, door) => (
        <ElevatorDoor key={door} floor={floor} door={door} night={night} />
      ))}
    </>
  )
}
