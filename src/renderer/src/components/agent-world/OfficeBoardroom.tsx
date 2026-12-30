import { useMemo } from 'react'
import { BOARDROOM } from '../../../../shared/agent-world-boardroom'
import { FLOOR_HEIGHT } from '../../../../shared/agent-world-office-layout'
import { translate } from '@/i18n/i18n'
import { Block, OfficeChair, Plant } from './OfficeFurniture'
import { OfficeSign } from './OfficeSign'
import { monitorTexture } from './office-textures'

const WALL_H = FLOOR_HEIGHT - 0.4
const DOOR_WIDTH = 1.2
/** Smoked glass, walnut and brass so the boardroom reads apart from the clear-glass rooms. */
const SMOKED_GLASS = '#1e293b'
const WALNUT = '#3b2416'
const BRASS = '#c9a227'

/** Top-floor executive boardroom: smoked glass, a long walnut table, a wall screen. */
export function OfficeBoardroom({ night }: { night: boolean }): React.JSX.Element {
  const { minX, maxX, minZ, maxZ, door, table } = BOARDROOM
  const width = maxX - minX
  const depth = maxZ - minZ
  const cx = (minX + maxX) / 2
  const cz = (minZ + maxZ) / 2
  const screen = useMemo(() => monitorTexture('code'), [])
  // South wall split around the door.
  const westLen = door.x - DOOR_WIDTH / 2 - minX
  const eastLen = maxX - (door.x + DOOR_WIDTH / 2)
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cx, 0.014, cz]} receiveShadow>
        <planeGeometry args={[width - 0.1, depth - 0.1]} />
        <meshStandardMaterial color="#1e2a44" roughness={1} />
      </mesh>
      {[
        { len: westLen, x: minX + westLen / 2 },
        { len: eastLen, x: maxX - eastLen / 2 }
      ].map((wall) => (
        <mesh key={wall.x} position={[wall.x, WALL_H / 2, maxZ]}>
          <boxGeometry args={[wall.len, WALL_H, 0.05]} />
          <meshStandardMaterial
            color={SMOKED_GLASS}
            transparent
            opacity={0.45}
            roughness={0.05}
            metalness={0.3}
            depthWrite={false}
          />
        </mesh>
      ))}
      <Block size={[width, 0.1, 0.1]} position={[cx, WALL_H, maxZ]} color={BRASS} metalness={0.6} />
      <Block size={[0.16, WALL_H, depth]} position={[minX, WALL_H / 2, cz]} color={WALNUT} />
      <group position={[table.x, 0, table.z]}>
        <Block
          size={[table.length, 0.08, 1.4]}
          position={[0, 0.76, 0]}
          color={WALNUT}
          roughness={0.3}
        />
        <Block size={[table.length - 0.6, 0.06, 0.5]} position={[0, 0.81, 0]} color="#111827" />
        {[-1, 1].map((side) => (
          <Block
            key={side}
            size={[0.18, 0.72, 1]}
            position={[(side * table.length) / 2.6, 0.36, 0]}
            color="#1f1410"
          />
        ))}
      </group>
      {BOARDROOM.seats.map((seat, i) => (
        <group
          key={`${seat.x}:${seat.z}`}
          position={[seat.x, 0, seat.z]}
          rotation={[0, BOARDROOM.seatFacings[i] ?? 0, 0]}
        >
          <OfficeChair accent={i === 0 ? BRASS : '#111827'} />
        </group>
      ))}
      <group position={[table.x, 0, minZ + 0.12]}>
        <Block size={[3.4, 1.7, 0.08]} position={[0, 1.75, 0]} color="#0b0f17" />
        <mesh position={[0, 1.75, 0.05]}>
          <planeGeometry args={[3.2, 1.55]} />
          <meshBasicMaterial
            map={screen}
            toneMapped={false}
            opacity={night ? 1 : 0.92}
            transparent
          />
        </mesh>
      </group>
      {[table.x - 1.6, table.x, table.x + 1.6].map((x) => (
        <mesh key={x} position={[x, WALL_H - 0.35, table.z]}>
          <cylinderGeometry args={[0.32, 0.32, 0.05, 18]} />
          <meshStandardMaterial
            color={BRASS}
            emissive="#fde68a"
            emissiveIntensity={night ? 1.4 : 0.5}
          />
        </mesh>
      ))}
      <group position={[maxX - 0.5, 0, maxZ - 0.6]}>
        <Plant scale={1.3} />
      </group>
      <group position={[cx, 2.75, maxZ + 0.1]}>
        <OfficeSign
          text={translate('agentWorld.boardroom', 'Boardroom · executive meetings')}
          tone="pm"
        />
      </group>
    </group>
  )
}
