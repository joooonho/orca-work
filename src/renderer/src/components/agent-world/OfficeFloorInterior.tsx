import { memo } from 'react'
import type { ThreeEvent } from '@react-three/fiber'
import { OfficeSign as Sign } from './OfficeSign'
import {
  CORE_MAX_X,
  deskSeat,
  FLOOR_HEIGHT,
  FLOOR_MAX_X,
  FLOOR_MAX_Z,
  FLOOR_MIN_X,
  FLOOR_MIN_Z,
  MEETING_ROOMS,
  PODS_PER_FLOOR,
  podCenter,
  SEATS_PER_POD
} from '../../../../shared/agent-world-office-layout'
import type { WorldFloor, WorldJuniorTable } from '../../../../shared/agent-world-model'
import { translate } from '@/i18n/i18n'
import { JuniorTables, PmOffice, RoomBoard } from './OfficePmSuite'
import { floorDisplayLabel } from './world-floor-label'
import {
  Block,
  DeskStation,
  MeetingTable,
  OfficeChair,
  PantryCounter,
  Plant,
  RoundTable,
  Sofa,
  Whiteboard
} from './OfficeFurniture'
import { WindowWall } from './OfficeFloorShell'
import { ElevatorDoors } from './ElevatorDoors'
import { OfficeBoardroom } from './OfficeBoardroom'

import type { SeatScreen } from './office-textures'
export type { SeatScreen } from './office-textures'

const POD_ACCENTS = [
  '#e07a5f',
  '#3d8bfd',
  '#81b29a',
  '#f2cc8f',
  '#9b5de5',
  '#00bbf9',
  '#f15bb5',
  '#43aa8b'
]
const INNER_WALL = '#f2efe9'

function Core({ floorIndex, night }: { floorIndex: number; night: boolean }): React.JSX.Element {
  const coreWidth = CORE_MAX_X - FLOOR_MIN_X
  const coreCx = (CORE_MAX_X + FLOOR_MIN_X) / 2
  const steps = 12
  return (
    <group>
      <Block
        size={[coreWidth, FLOOR_HEIGHT, 10]}
        position={[coreCx, FLOOR_HEIGHT / 2, -5]}
        color="#d3cfc7"
      />
      <ElevatorDoors floor={floorIndex} night={night} />
      {Array.from({ length: steps }, (_, i) => (
        <Block
          key={i}
          size={[2.2, 0.28 * (i + 1), 0.6]}
          position={[FLOOR_MIN_X + 1.6, (0.28 * (i + 1)) / 2, 1.2 + i * 0.6]}
          color={i % 2 ? '#bdb8b0' : '#c7c2ba'}
        />
      ))}
      <Block
        size={[0.06, 1, 7.4]}
        position={[FLOOR_MIN_X + 2.75, 2.2, 4.5]}
        color="#4b5563"
        metalness={0.6}
      />
    </group>
  )
}

function MeetingRooms({
  labels,
  skipFirst
}: {
  labels: readonly string[]
  skipFirst: boolean
}): React.JSX.Element {
  const wallH = FLOOR_HEIGHT - 0.4
  return (
    <group>
      {MEETING_ROOMS.map((room, i) => {
        // On Work floors room A is the PM office, drawn by PmOffice.
        if (skipFirst && i === 0) {
          return null
        }
        const cx = (room.minX + room.maxX) / 2
        const cz = (room.minZ + room.maxZ) / 2
        const width = room.maxX - room.minX
        const sideLen = (width - 1.3) / 2
        return (
          <group key={room.id}>
            {[-1, 1].map((side) => (
              <mesh key={side} position={[cx + side * (0.65 + sideLen / 2), wallH / 2, room.maxZ]}>
                <boxGeometry args={[sideLen, wallH, 0.04]} />
                <meshStandardMaterial
                  color="#cfe8f5"
                  transparent
                  opacity={0.22}
                  roughness={0.05}
                  depthWrite={false}
                />
              </mesh>
            ))}
            <Block size={[width, 0.08, 0.08]} position={[cx, wallH, room.maxZ]} color="#3c4552" />
            <Block
              size={[0.14, wallH, room.maxZ - room.minZ]}
              position={[room.maxX, wallH / 2, cz]}
              color={INNER_WALL}
            />
            <group position={[cx, 0, cz]}>
              <MeetingTable length={2.6} />
            </group>
            {room.seats.map((seat) => (
              <group
                key={`${seat.x}:${seat.z}`}
                position={[seat.x, 0, seat.z]}
                rotation={[0, seat.x < cx ? Math.PI / 2 : -Math.PI / 2, 0]}
              >
                <OfficeChair accent="#4b5563" />
              </group>
            ))}
            <group position={[cx, 0, room.minZ + 0.14]}>
              <Whiteboard width={width - 2} />
            </group>
            <group position={[cx, 2.75, room.maxZ + 0.1]}>
              <Sign text={labels[i] ?? room.id} tone="room" />
            </group>
          </group>
        )
      })}
    </group>
  )
}

/** Sofa corner always; the pantry half gives way to the boardroom on the top floor. */
function Lounge({ pantry }: { pantry: boolean }): React.JSX.Element {
  return (
    <group>
      <group position={[5.2, 0, -9.2]}>
        <Sofa color="#c8553d" width={3.4} />
      </group>
      <group position={[1.6, 0, -6.2]} rotation={[0, Math.PI / 2, 0]}>
        <Sofa color="#2a6f97" width={2.2} />
      </group>
      <Block size={[1.6, 0.36, 0.8]} position={[5, 0.18, -7.2]} color="#7a5539" roughness={0.4} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[4.6, 0.012, -7.2]} receiveShadow>
        <circleGeometry args={[2.3, 32]} />
        <meshStandardMaterial color="#e9dcc6" roughness={1} />
      </mesh>
      {pantry ? (
        <>
          <group position={[12.6, 0, -9.6]}>
            <PantryCounter length={3} />
          </group>
          {[-6.6, -5.2].map((z) => (
            <group key={z} position={[10.5, 0, z]}>
              <RoundTable />
            </group>
          ))}
          <group position={[14.3, 0, -7.6]}>
            <Plant scale={1.2} />
          </group>
        </>
      ) : null}
      <group position={[7.8, 0, -9.4]}>
        <Plant scale={1.4} />
      </group>
    </group>
  )
}

function Pod({
  podIndex,
  label,
  screens,
  onDesk
}: {
  podIndex: number
  label: string | null
  screens: ReadonlyMap<string, SeatScreen>
  onDesk?: (podIndex: number, seatIndex: number, x: number, y: number) => void
}): React.JSX.Element {
  const center = podCenter(podIndex)
  const accent = label ? POD_ACCENTS[podIndex % POD_ACCENTS.length] : '#6b7280'
  return (
    <group>
      {Array.from({ length: SEATS_PER_POD }, (_, seatIndex) => {
        const seat = deskSeat(podIndex, seatIndex)
        return (
          <group
            key={seatIndex}
            position={[seat.seat.x, 0, seat.seat.z]}
            rotation={[0, seat.facing, 0]}
            onClick={
              onDesk
                ? (event: ThreeEvent<MouseEvent>) => {
                    event.stopPropagation()
                    onDesk(
                      podIndex,
                      seatIndex,
                      event.nativeEvent.clientX,
                      event.nativeEvent.clientY
                    )
                  }
                : undefined
            }
          >
            <DeskStation
              accent={accent}
              screen={screens.get(`${podIndex}:${seatIndex}`) ?? 'off'}
            />
          </group>
        )
      })}
      <Block
        size={[3.1, 0.42, 0.05]}
        position={[center.x, 0.97, center.z]}
        color="#dfe6ea"
        roughness={0.9}
      />
      <Block size={[3.1, 0.05, 0.08]} position={[center.x, 1.2, center.z]} color={accent} />
      {label ? (
        <group position={[center.x, 2.5, center.z]}>
          <Sign text={label} tone="team" />
        </group>
      ) : null}
    </group>
  )
}

function podLabel(floor: WorldFloor, podIndex: number): string | null {
  const pod = floor.pods.find((p) => p.podIndex === podIndex)
  if (!pod || pod.extends !== undefined) {
    return null
  }
  return pod.kind === 'pm-staff'
    ? translate('agentWorld.pmStaff', 'PM staff · document box')
    : pod.label
}

function OfficeFloorInteriorImpl({
  floor,
  screens,
  juniorTables,
  night,
  boardroom,
  onDesk
}: {
  floor: WorldFloor
  screens: ReadonlyMap<string, SeatScreen>
  juniorTables: readonly WorldJuniorTable[]
  night: boolean
  /** Top floor: draw the executive boardroom in the lounge's pantry corner. */
  boardroom: boolean
  /** Click on a desk; the caller decides whether it is an empty one. */
  onDesk?: (floor: number, podIndex: number, seatIndex: number, x: number, y: number) => void
}): React.JSX.Element {
  const accent = floor.color ?? '#f59e0b'
  const label = floorDisplayLabel(floor)
  return (
    <group>
      <WindowWall
        axis="x"
        at={FLOOR_MIN_Z}
        from={CORE_MAX_X}
        to={FLOOR_MAX_X}
        cut={false}
        night={night}
      />
      <WindowWall axis="z" at={FLOOR_MIN_X} from={0} to={FLOOR_MAX_Z} cut={false} night={night} />
      <WindowWall axis="x" at={FLOOR_MAX_Z} from={FLOOR_MIN_X} to={FLOOR_MAX_X} cut night={night} />
      <WindowWall axis="z" at={FLOOR_MAX_X} from={FLOOR_MIN_Z} to={FLOOR_MAX_Z} cut night={night} />
      <Core floorIndex={floor.index} night={night} />
      <MeetingRooms
        labels={[`${label} · Room A`, `${label} · Room B`]}
        skipFirst={floor.hasPmOffice}
      />
      {floor.hasPmOffice ? (
        <>
          <PmOffice
            label={translate('agentWorld.pmOffice', 'PM office · {{name}}', { name: label })}
            accent={accent}
            screen={screens.get('pm') ?? 'off'}
          />
          <RoomBoard label={translate('agentWorld.roomBoard', 'Messenger rooms')} night={night} />
        </>
      ) : null}
      <JuniorTables tables={juniorTables} screens={screens} />
      <Lounge pantry={!boardroom} />
      {boardroom ? <OfficeBoardroom night={night} /> : null}
      {Array.from({ length: PODS_PER_FLOOR }, (_, podIndex) => (
        <Pod
          key={podIndex}
          podIndex={podIndex}
          label={podLabel(floor, podIndex)}
          screens={screens}
          onDesk={onDesk ? (pod, seat, x, y) => onDesk(floor.index, pod, seat, x, y) : undefined}
        />
      ))}
      {[-8, -3.6, 2, 7.6, 13.4].map((x) => (
        <group key={x} position={[x, 0, FLOOR_MAX_Z - 0.6]}>
          <Plant />
        </group>
      ))}
    </group>
  )
}

type InteriorProps = Parameters<typeof OfficeFloorInteriorImpl>[0]

function sameScreens(
  a: ReadonlyMap<string, SeatScreen>,
  b: ReadonlyMap<string, SeatScreen>
): boolean {
  if (a === b) {
    return true
  }
  if (a.size !== b.size) {
    return false
  }
  for (const [k, v] of a) {
    if (b.get(k) !== v) {
      return false
    }
  }
  return true
}

/** Only what the interior draws: the layout object itself is rebuilt on every snapshot. */
export function sameInteriorProps(a: InteriorProps, b: InteriorProps): boolean {
  const fa = a.floor
  const fb = b.floor
  return (
    a.night === b.night &&
    a.boardroom === b.boardroom &&
    a.onDesk === b.onDesk &&
    fa.index === fb.index &&
    fa.kind === fb.kind &&
    fa.label === fb.label &&
    fa.color === fb.color &&
    fa.hasPmOffice === fb.hasPmOffice &&
    JSON.stringify(fa.pods) === JSON.stringify(fb.pods) &&
    JSON.stringify(a.juniorTables) === JSON.stringify(b.juniorTables) &&
    sameScreens(a.screens, b.screens)
  )
}

/**
 * Why: the demo/live snapshot rebuilds the layout every tick, which re-rendered the
 * whole floor (~1,000 elements in dev React) and caused periodic 60–110 ms frames.
 */
export const OfficeFloorInterior = memo(OfficeFloorInteriorImpl, sameInteriorProps)
