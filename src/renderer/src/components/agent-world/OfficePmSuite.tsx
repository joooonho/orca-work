import { useMemo } from 'react'
import {
  CORE_MAX_X,
  FLOOR_HEIGHT,
  juniorTable,
  PM_OFFICE,
  pmDesk,
  ROOM_BOARD_SPOT
} from '../../../../shared/agent-world-office-layout'
import type { WorldJuniorTable } from '../../../../shared/agent-world-model'
import { Block, DeskStation, OfficeChair, Plant, Sofa } from './OfficeFurniture'
import { OfficeSign } from './OfficeSign'
import { monitorTexture } from './office-textures'
import type { SeatScreen } from './OfficeFloorInterior'

/** Glass partition panel; transparent so the PM stays visible from the floor. */
function Glass({
  size,
  position
}: {
  size: [number, number, number]
  position: [number, number, number]
}): React.JSX.Element {
  return (
    <mesh position={position}>
      <boxGeometry args={size} />
      <meshStandardMaterial
        color="#cfe8f5"
        transparent
        opacity={0.2}
        roughness={0.05}
        depthWrite={false}
      />
    </mesh>
  )
}

/** The team lead room: glass on two sides, executive desk, guest chairs, sofa. */
export function PmOffice({
  label,
  accent,
  screen
}: {
  label: string
  accent: string
  screen: SeatScreen
}): React.JSX.Element {
  const desk = pmDesk()
  const wallH = FLOOR_HEIGHT - 0.4
  const width = PM_OFFICE.maxX - PM_OFFICE.minX
  const depth = PM_OFFICE.maxZ - PM_OFFICE.minZ
  const cx = (PM_OFFICE.minX + PM_OFFICE.maxX) / 2
  const cz = (PM_OFFICE.minZ + PM_OFFICE.maxZ) / 2
  const sideLen = (width - 1.3) / 2
  return (
    <group>
      {[-1, 1].map((side) => (
        <Glass
          key={side}
          size={[sideLen, wallH, 0.04]}
          position={[cx + side * (0.65 + sideLen / 2), wallH / 2, PM_OFFICE.maxZ]}
        />
      ))}
      <Glass size={[0.04, wallH, depth]} position={[PM_OFFICE.maxX, wallH / 2, cz]} />
      <Block size={[width, 0.08, 0.08]} position={[cx, wallH, PM_OFFICE.maxZ]} color={accent} />
      <Block size={[0.08, 0.08, depth]} position={[PM_OFFICE.maxX, wallH, cz]} color={accent} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cx, 0.011, cz]} receiveShadow>
        <planeGeometry args={[width - 0.3, depth - 0.3]} />
        <meshStandardMaterial color="#e8e1d3" roughness={1} />
      </mesh>
      <group position={[desk.seat.x, 0, desk.seat.z]} rotation={[0, desk.facing, 0]}>
        <DeskStation accent={accent} screen={screen} />
      </group>
      {[-0.55, 0.55].map((dx) => (
        <group
          key={dx}
          position={[desk.seat.x + dx, 0, desk.visitor.z - 0.25]}
          rotation={[0, Math.PI, 0]}
        >
          <OfficeChair accent="#6b7280" />
        </group>
      ))}
      <Block
        size={[0.35, 2, 3]}
        position={[CORE_MAX_X + 0.25, 1, PM_OFFICE.minZ + 2]}
        color="#8a6a4f"
        roughness={0.6}
      />
      <group position={[PM_OFFICE.maxX - 0.6, 0, cz - 0.6]} rotation={[0, -Math.PI / 2, 0]}>
        <Sofa color="#475569" width={1.8} />
      </group>
      <group position={[PM_OFFICE.maxX - 0.6, 0, PM_OFFICE.minZ + 0.6]}>
        <Plant scale={1.2} />
      </group>
      <group position={[cx, 2.75, PM_OFFICE.maxZ + 0.1]}>
        <OfficeSign text={label} tone="pm" />
      </group>
    </group>
  )
}

/** Wall screen next to the elevators where the PM posts to messenger rooms. */
export function RoomBoard({ label, night }: { label: string; night: boolean }): React.JSX.Element {
  const texture = useMemo(() => monitorTexture('terminal'), [])
  return (
    <group position={[CORE_MAX_X + 0.06, 0, ROOM_BOARD_SPOT.z]}>
      <Block size={[0.08, 1, 1.5]} position={[0, 1.55, 0]} color="#1b1e24" />
      <mesh position={[0.05, 1.55, 0]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[1.38, 0.88]} />
        <meshBasicMaterial map={texture} toneMapped={false} opacity={night ? 1 : 0.9} transparent />
      </mesh>
      <group position={[0.3, 2.35, 0]}>
        <OfficeSign text={label} tone="room" />
      </group>
    </group>
  )
}

/** High table with a laptop where a sub-agent works standing. */
export function JuniorTables({
  tables,
  screens
}: {
  tables: readonly WorldJuniorTable[]
  screens: ReadonlyMap<string, SeatScreen>
}): React.JSX.Element {
  return (
    <group>
      {tables.map((table) => {
        const at = juniorTable(table.podIndex, table.slot)
        const facing = table.slot % 2 === 0 ? Math.PI / 2 : -Math.PI / 2
        const screen = screens.get(`j:${table.podIndex}:${table.slot}`) ?? 'off'
        return (
          <group
            key={`${table.podIndex}:${table.slot}`}
            position={[at.x, 0, at.z]}
            rotation={[0, facing, 0]}
          >
            <Block size={[0.5, 0.04, 0.42]} position={[0, 1.05, 0]} color="#f3f1ec" />
            <Block
              shadow={false}
              size={[0.05, 1.03, 0.05]}
              position={[0, 0.52, 0]}
              color="#2f3136"
            />
            <Block
              shadow={false}
              size={[0.36, 0.02, 0.24]}
              position={[0, 1.08, -0.02]}
              color="#2b2d33"
            />
            <LaptopScreen screen={screen} />
          </group>
        )
      })}
    </group>
  )
}

function LaptopScreen({ screen }: { screen: SeatScreen }): React.JSX.Element {
  const texture = useMemo(() => monitorTexture(screen), [screen])
  return (
    <group position={[0, 1.2, 0.1]} rotation={[-0.25, 0, 0]}>
      <Block shadow={false} size={[0.36, 0.24, 0.015]} position={[0, 0, 0]} color="#2b2d33" />
      <mesh position={[0, 0, -0.009]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[0.33, 0.21]} />
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
    </group>
  )
}
