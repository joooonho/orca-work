import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { Environment, Lightformer, OrbitControls, PerformanceMonitor } from '@react-three/drei'
import * as THREE from 'three'
import { FLOOR_HEIGHT } from '../../../../shared/agent-world-office-layout'
import { boardroomFloor } from '../../../../shared/agent-world-boardroom'
import type { WorldLayout } from '../../../../shared/agent-world-model'
import { AgentCharacter } from './AgentCharacter'
import { WorldParentLinks } from './WorldParentLinks'
import { FloorFinishes } from './OfficeFloorShell'
import { BuildingRoof, FloorStage, type FloorLifts } from './OfficeBuilding'
import { OfficeFloorInterior, type SeatScreen } from './OfficeFloorInterior'
import { OfficeSurroundings } from './OfficeSurroundings'
import { worldNow, type WorldSimulation } from './world-simulation'
import {
  INITIAL_QUALITY_FACTOR,
  LabelBudget,
  qualityForFactor,
  viewLodDistance
} from './world-render-budget'
import { WorldSimulationContext } from './world-simulation-context'
import { WorldCameraRig, type CameraFocus } from './WorldCameraRig'
import { RingingPhones } from './RingingPhones'
import { YouMarker } from './YouMarker'
import type { WorldCommands } from './useWorldCommands'
import type { RestStage } from './world-idle-grace'
import { FloorBoards } from './FloorBoards'
import { FramePace, FrameThrottle } from './useFrameThrottle'
import { clearOfficeTextureCache } from './office-textures'
import { clearSignTextureCache } from './FloorSignboard'
import { clearSharedSceneResources } from './world-static-batch'
import type { FloorBoards as FloorBoardData } from './world-boards'
import { createWorldOccluders, mountedOccluders, WorldOccludersContext } from './world-occluders'
import { floorMode, type FloorAttention, type FloorView } from './world-floor-nav'
import type { MonitorShot } from './useMonitorPanel'

export type { FloorView } from './world-floor-nav'

type OfficeSceneProps = {
  layout: WorldLayout
  sim: WorldSimulation
  floorView: FloorView
  night: boolean
  selectedId: string | null
  onSelect: (paneKey: string | null) => void
  onFloorView: (view: FloorView) => void
  floorStatus: ReadonlyMap<number, FloorAttention>
  /** Fly the camera to this agent (new nonce = new flight). */
  flyTo: CameraFocus | null
  boards: ReadonlyMap<number, FloorBoardData>
  onReveal: (paneKey: string, target: 'terminal' | 'workspace') => void
  /** Monitor close-up the camera holds while an agent's panel is up. */
  shot: MonitorShot | null
  /** In-world commands: right-click menus, desk clicks and the "you" marker. */
  commands: WorldCommands
  /** Grace-period stage per agent: picks the ✅ / screensaver monitor for finished agents. */
  restStages: ReadonlyMap<string, RestStage>
}

function SimulationTicker({ sim }: { sim: WorldSimulation }): null {
  const last = useRef<number | null>(null)
  useFrame(() => {
    const now = worldNow()
    // Why: wall-clock delta (not the clamped frame delta) keeps walking speed
    // correct on slow software-GL machines that render only a few fps.
    const dt = last.current === null ? 0 : Math.min(now - last.current, 1)
    last.current = now
    sim.update(dt, now)
  })
  return null
}

/** Commits last frame's label reports before characters read them (runs first). */
function BudgetTicker({ budget }: { budget: LabelBudget }): null {
  useFrame(() => budget.commit(), -1)
  return null
}

/** Warm interior fill for an open floor (unshadowed to stay cheap). */
function FloorLights({ night }: { night: boolean }): React.JSX.Element {
  return (
    <>
      {[-5, 4, 11].map((x) => (
        <pointLight
          key={x}
          position={[x, 3.1, 1]}
          intensity={night ? 22 : 5}
          distance={15}
          decay={1.6}
          color="#ffe2b8"
        />
      ))}
    </>
  )
}

function Lighting({ night, shadows }: { night: boolean; shadows: boolean }): React.JSX.Element {
  return (
    <>
      <hemisphereLight
        args={[night ? '#3b4a6b' : '#dbeafe', night ? '#1a1410' : '#8a7a63', night ? 0.35 : 0.9]}
      />
      <ambientLight intensity={night ? 0.15 : 0.25} />
      <directionalLight
        position={night ? [-30, 45, 20] : [38, 48, 28]}
        intensity={night ? 0.35 : 2.4}
        color={night ? '#9db4ff' : '#fff1dc'}
        castShadow={shadows}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
        // Why: PCF blurs over this many texels; softer contact shadows at no extra passes.
        shadow-radius={3}
        shadow-camera-left={-34}
        shadow-camera-right={34}
        shadow-camera-top={50}
        shadow-camera-bottom={-34}
        shadow-camera-near={1}
        shadow-camera-far={200}
      />
      <Environment resolution={128}>
        <Lightformer
          intensity={night ? 0.4 : 2}
          position={[0, 10, 0]}
          rotation-x={Math.PI / 2}
          scale={[40, 40, 1]}
        />
        <Lightformer
          intensity={night ? 0.2 : 1}
          position={[30, 5, 0]}
          rotation-y={-Math.PI / 2}
          scale={[30, 8, 1]}
          color="#bcd7ff"
        />
      </Environment>
    </>
  )
}

/** Screen key per resident; PM desk and junior tables have their own slots. */
function screenKey(r: WorldLayout['residents'][number]): string {
  if (r.role === 'pm') {
    return 'pm'
  }
  return r.role === 'sub' ? `j:${r.podIndex}:${r.seatIndex}` : `${r.podIndex}:${r.seatIndex}`
}

function restScreen(stage: RestStage | undefined): SeatScreen {
  if (stage === 'done-screen') {
    return 'done'
  }
  return stage === 'screensaver' || stage === 'coffee-trip' ? 'screensaver' : 'off'
}

function seatScreens(
  layout: WorldLayout,
  stages: ReadonlyMap<string, RestStage>
): Map<number, Map<string, SeatScreen>> {
  const byFloor = new Map<number, Map<string, SeatScreen>>()
  for (const r of layout.residents) {
    const screens = byFloor.get(r.floor) ?? new Map<string, SeatScreen>()
    const state = r.card.dotState
    const screen: SeatScreen =
      state === 'done' || state === 'idle'
        ? restScreen(stages.get(r.paneKey))
        : r.card.toolName === 'Bash'
          ? 'terminal'
          : 'code'
    screens.set(screenKey(r), screen)
    byFloor.set(r.floor, screens)
  }
  return byFloor
}

export function OfficeScene({
  layout,
  sim,
  floorView,
  night,
  selectedId,
  onSelect,
  onFloorView,
  floorStatus,
  flyTo,
  boards,
  onReveal,
  shot,
  commands,
  restStages
}: OfficeSceneProps): React.JSX.Element {
  const screens = useMemo(() => seatScreens(layout, restStages), [layout, restStages])
  const viewRef = useRef(floorView)
  viewRef.current = floorView
  const lifts = useMemo<FloorLifts>(() => new Map(), [])
  // Why: only the open floor shows people; agents elsewhere keep simulating but are not drawn.
  const floorY = useCallback(
    (floor: number): number | null =>
      viewRef.current === floor ? floor * FLOOR_HEIGHT + (lifts.get(floor) ?? 0) : null,
    [lifts]
  )
  // Why: the building grows up to 16 floors; pull the exterior shot and zoom limit back with it.
  const overviewScale = Math.max(1, layout.floors.length / 6)
  const focusY =
    floorView === 'all' ? (layout.floors.length * FLOOR_HEIGHT) / 2 : floorView * FLOOR_HEIGHT
  const occluders = useMemo(() => createWorldOccluders(), [])
  // Why: frame time picks the tier (resolution, label cap, LOD) so big offices stay smooth.
  // It opens at medium (dpr 1, no shadows) and only steps down, so 'high' and its shadows are
  // never used for now.
  const [perfFactor, setPerfFactor] = useState(INITIAL_QUALITY_FACTOR)
  // Why: character detail is a visibility toggle with no shader recompile, so it follows the
  // live factor and recovers (up to the opening tier); resolution (perfFactor) only steps down.
  const [lodFactor, setLodFactor] = useState(INITIAL_QUALITY_FACTOR)
  const quality = qualityForFactor(perfFactor)
  const lodTier = qualityForFactor(lodFactor)
  const budget = useMemo(() => new LabelBudget(), [])
  const pace = useMemo(() => new FramePace(), [])
  const viewingFloor = floorView !== 'all'
  useEffect(() => {
    budget.cap = quality.labelCap
    budget.lodDistance = viewLodDistance(lodTier, viewingFloor)
    budget.fullCap = lodTier.fullCap
  }, [budget, quality, lodTier, viewingFloor])
  const floorCount = layout.floors.length
  const openOccluders = useMemo(
    () =>
      mountedOccluders(
        occluders,
        floorView === 'all' || floorView >= floorCount ? [] : [floorView]
      ),
    [occluders, floorView, floorCount]
  )
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  // Why: shared textures/materials are module-level; without this, every reopen of the
  // popout keeps the previous session's canvases (and their GPU copies) alive.
  useEffect(
    () => () => {
      clearOfficeTextureCache()
      clearSignTextureCache()
      clearSharedSceneResources()
    },
    []
  )
  const juniorTablesByFloor = useMemo(() => {
    const byFloor = new Map<number, WorldLayout['juniorTables']>()
    for (const table of layout.juniorTables) {
      byFloor.set(table.floor, [...(byFloor.get(table.floor) ?? []), table])
    }
    return byFloor
  }, [layout])

  return (
    <Canvas
      // Why: costs nothing while the sun's castShadow is off — three skips the shadow pass,
      // never allocates the shadow map and compiles shaders without shadow code.
      shadows="percentage"
      dpr={quality.dpr}
      camera={{ position: [19, 19, 24], fov: 38, near: 0.5, far: 900 }}
      gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping }}
      onPointerMissed={() => onSelect(null)}
    >
      <color attach="background" args={[night ? '#0b1020' : '#cfe3f5']} />
      <fog attach="fog" args={[night ? '#0b1020' : '#d6e6f3', 90, 260]} />
      <WorldSimulationContext.Provider value={sim}>
        <WorldOccludersContext.Provider value={openOccluders}>
          <PerformanceMonitor
            factor={INITIAL_QUALITY_FACTOR}
            flipflops={4}
            // Why: frames are capped on purpose (FrameThrottle); judge fps against that cap.
            bounds={pace.bounds}
            // Why: only ever step quality down. Flipping back up re-enables shadows, which
            // recompiles every material and caused the very hitches it was reacting to.
            onChange={({ factor }) => {
              setPerfFactor((current) => Math.min(current, factor))
              setLodFactor(Math.min(factor, INITIAL_QUALITY_FACTOR))
            }}
            onFallback={() => setPerfFactor(0)}
          />
          <BudgetTicker budget={budget} />
          <FrameThrottle pace={pace} />
          <Lighting night={night} shadows={quality.shadows} />
          <OfficeSurroundings night={night} />
          {layout.floors.map((floor) => (
            <FloorStage
              key={floor.index}
              floor={floor}
              mode={floorMode(floor.index, floorView)}
              overview={floorView === 'all'}
              night={night}
              lifts={lifts}
              status={floorStatus.get(floor.index)}
              onPick={onFloorView}
              interior={
                <>
                  <FloorFinishes slabRef={occluders[floor.index]} />
                  <FloorLights night={night} />
                  <OfficeFloorInterior
                    floor={floor}
                    screens={screens.get(floor.index) ?? new Map()}
                    juniorTables={juniorTablesByFloor.get(floor.index) ?? []}
                    night={night}
                    boardroom={floor.index === boardroomFloor(floorCount)}
                    onDesk={commands.openDeskMenu}
                  />
                  <FloorBoards
                    boards={boards.get(floor.index)}
                    hasPmOffice={floor.hasPmOffice}
                    onReveal={onReveal}
                  />
                </>
              }
            />
          ))}
          {floorView === 'all' ? <BuildingRoof floors={floorCount} night={night} /> : null}
          {layout.residents.map((resident) => (
            <AgentCharacter
              key={resident.paneKey}
              card={resident.card}
              role={resident.role}
              sim={sim}
              floorY={floorY}
              budget={budget}
              selected={resident.paneKey === selectedId}
              onSelect={onSelect}
              onHover={setHoveredId}
              onMenu={commands.openAgentMenu}
            />
          ))}
          <RingingPhones sim={sim} floorY={floorY} />
          <YouMarker sim={sim} feed={commands.feed} floorY={floorY} />
          <WorldParentLinks
            layout={layout}
            sim={sim}
            focusId={hoveredId ?? selectedId}
            floorY={floorY}
          />
        </WorldOccludersContext.Provider>
      </WorldSimulationContext.Provider>
      <SimulationTicker sim={sim} />
      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.08}
        maxPolarAngle={Math.PI * 0.46}
        minDistance={8}
        maxDistance={Math.max(110, 60 + layout.floors.length * 7)}
        target={[1, 0.6, 1]}
        // Why: WorldCameraRig owns panning (right-drag, shift/cmd+left-drag): sideways along
        // the ground, up/down along world Y only, clamped to the lot and the building height.
        // panSpeed stays here as the speed it reads.
        enablePan={false}
        panSpeed={1.2}
      />
      <WorldCameraRig
        targetY={focusY}
        viewKey={String(floorView)}
        focus={flyTo}
        sim={sim}
        shot={shot}
        floors={floorCount}
        overviewScale={overviewScale}
      />
    </Canvas>
  )
}
