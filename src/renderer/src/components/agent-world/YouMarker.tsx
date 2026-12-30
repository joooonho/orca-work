import { useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import type * as THREE from 'three'
import { translate } from '@/i18n/i18n'
import { worldNow, type WorldSimulation } from './world-simulation'
import {
  YOU_MARKER_OFFSET,
  type ActiveInstruction,
  type InstructionFeed
} from './world-instructions'

/**
 * The user's stand-in when giving an order: a small hovering camera drone
 * beside the target, with the instruction as a violet bubble.
 */
export function YouMarker({
  sim,
  feed,
  floorY
}: {
  sim: WorldSimulation
  feed: InstructionFeed
  floorY: (floor: number) => number | null
}): React.JSX.Element {
  const group = useRef<THREE.Group>(null)
  const [shown, setShown] = useState<ActiveInstruction | null>(null)
  const shownRef = useRef<ActiveInstruction | null>(null)
  useFrame(({ clock }) => {
    const active = feed.current(worldNow())
    if (active !== shownRef.current) {
      shownRef.current = active
      setShown(active)
    }
    const node = group.current
    const target = active ? sim.get(active.paneKey) : undefined
    const y = target ? floorY(target.floor) : null
    if (!node) {
      return
    }
    node.visible = Boolean(target) && y !== null
    if (!target || y === null) {
      return
    }
    const bob = Math.sin(clock.elapsedTime * 2.4) * 0.06
    node.position.set(
      target.x + YOU_MARKER_OFFSET.x,
      y + YOU_MARKER_OFFSET.y + bob,
      target.z + YOU_MARKER_OFFSET.z
    )
    // Why: the drone's lens points at the agent it is talking to.
    node.rotation.y = Math.atan2(-YOU_MARKER_OFFSET.x, -YOU_MARKER_OFFSET.z)
  })
  return (
    <group ref={group} visible={false}>
      <mesh castShadow>
        <boxGeometry args={[0.44, 0.26, 0.34]} />
        <meshStandardMaterial color="#312e81" roughness={0.35} metalness={0.4} />
      </mesh>
      <mesh position={[0, 0, 0.15]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.07, 0.08, 0.06, 16]} />
        <meshStandardMaterial color="#111827" emissive="#a78bfa" emissiveIntensity={1.2} />
      </mesh>
      <mesh position={[0, 0.16, 0]}>
        <torusGeometry args={[0.2, 0.015, 8, 24]} />
        <meshBasicMaterial color="#c4b5fd" toneMapped={false} />
      </mesh>
      {shown ? (
        <Html position={[0, 0.45, 0]} center zIndexRange={[40, 0]}>
          <div className="relative w-max max-w-[240px] -translate-y-1/2 rounded-2xl bg-violet-600 px-3 py-1.5 text-[12px] leading-snug text-white shadow-lg">
            <div className="line-clamp-3 min-w-[120px]">
              <span className="mr-1 font-semibold">
                {translate('agentWorld.command.you', 'You')}:
              </span>
              {shown.text}
            </div>
            <span className="absolute top-full left-1/2 -translate-x-1/2 border-x-[6px] border-t-[7px] border-x-transparent border-t-violet-600" />
          </div>
        </Html>
      ) : null}
    </group>
  )
}
