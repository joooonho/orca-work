import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import type * as THREE from 'three'
import type { WorldSimulation } from './world-simulation'

/** Enough for a busy floor; extra rings past this are simply not drawn. */
const MAX_RINGING = 8

/**
 * Ringing desk phones: the handset jitters above its cradle and an amber
 * ripple spreads around it until the callee picks up.
 */
export function RingingPhones({
  sim,
  floorY
}: {
  sim: WorldSimulation
  floorY: (floor: number) => number | null
}): React.JSX.Element {
  const slots = useRef<(THREE.Group | null)[]>([])
  useFrame(({ clock }) => {
    const ringing = sim.ringingPhones()
    const t = clock.elapsedTime
    slots.current.forEach((group, i) => {
      if (!group) {
        return
      }
      const phone = ringing[i]
      const y = phone ? floorY(phone.floor) : null
      group.visible = y !== null && phone !== undefined
      if (!phone || y === null) {
        return
      }
      group.position.set(phone.x, y + phone.y, phone.z)
      const [handset, near, far] = group.children
      handset.position.y = 0.06 + Math.abs(Math.sin(t * 22)) * 0.03
      handset.rotation.z = Math.sin(t * 30) * 0.18
      const ripple = (t * 1.6) % 1
      near.scale.setScalar(0.4 + ripple * 1.6)
      far.scale.setScalar(0.4 + ((ripple + 0.5) % 1) * 1.6)
    })
  })
  return (
    <group>
      {Array.from({ length: MAX_RINGING }, (_, i) => (
        <group
          key={i}
          ref={(node) => {
            slots.current[i] = node
          }}
          visible={false}
        >
          <mesh>
            <boxGeometry args={[0.2, 0.04, 0.07]} />
            <meshStandardMaterial color="#f59e0b" emissive="#f59e0b" emissiveIntensity={0.8} />
          </mesh>
          {[0, 1].map((ring) => (
            <mesh key={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
              <ringGeometry args={[0.16, 0.2, 24]} />
              <meshBasicMaterial color="#fbbf24" transparent opacity={0.75} toneMapped={false} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  )
}
