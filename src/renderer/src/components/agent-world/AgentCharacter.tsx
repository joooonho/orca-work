import { isDragClick } from './world-floor-nav'
import { useMemo, useRef, useState } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import type * as THREE from 'three'
import type { DashboardCard } from '../../../../shared/dashboard-snapshot'
import type { WorldRole } from '../../../../shared/agent-world-model'
import { worldNow, type CharacterBubble, type WorldSimulation } from './world-simulation'
import { characterAppearance, STATE_COLORS } from './character-appearance'
import { animateRig, RIG_KEYS, type CharacterRig } from './character-rig'
import { bodyDims } from './character-traits'
import { faceExpression } from './character-face'
import { hashString } from './world-character-goals'
import { CharacterBody, CharacterStandIn } from './CharacterBody'
import { NameTag, SpeechBubble, StatusMarker } from './CharacterLabels'
import { characterLod, type CharacterLod, type LabelBudget } from './world-render-budget'

type AgentCharacterProps = {
  card: DashboardCard
  role: WorldRole
  sim: WorldSimulation
  floorY: (floor: number) => number | null
  budget: LabelBudget
  selected: boolean
  onSelect: (paneKey: string) => void
  onHover: (paneKey: string | null) => void
  /** Right-click: open the command menu at the pointer. */
  onMenu: (paneKey: string, x: number, y: number) => void
}

/** Sub-agents are drawn smaller so they read as juniors around their pod. */
const JUNIOR_SCALE = 0.78

function rigComplete(rig: Partial<CharacterRig>): rig is CharacterRig {
  return RIG_KEYS.every((key) => Boolean(rig[key]))
}

/** One agent: a low-poly office worker animated from the shared simulation. */
export function AgentCharacter({
  card,
  role,
  sim,
  floorY,
  budget,
  selected,
  onSelect,
  onHover,
  onMenu
}: AgentCharacterProps): React.JSX.Element {
  const scale = role === 'sub' ? JUNIOR_SCALE : 1
  const look = useMemo(
    () => characterAppearance(card.paneKey, card.agentType),
    [card.paneKey, card.agentType]
  )
  const dims = useMemo(() => bodyDims(look.build), [look.build])
  const phase = useMemo(() => (hashString(card.paneKey) % 1000) / 100, [card.paneKey])
  const root = useRef<THREE.Group>(null)
  const fullBody = useRef<THREE.Group>(null)
  const capsule = useRef<THREE.Group>(null)
  const ring = useRef<THREE.Mesh>(null)
  const rig = useRef<Partial<CharacterRig>>({})
  const lod = useRef<CharacterLod>('full')
  const [bubble, setBubble] = useState<CharacterBubble | null>(null)
  const [shown, setShown] = useState(true)
  const bubbleRef = useRef<CharacterBubble | null>(null)
  const shownRef = useRef(true)
  const pinned = selected || card.dotState === 'blocked' || card.dotState === 'waiting'

  useFrame(({ clock, camera }, dt) => {
    const state = sim.get(card.paneKey)
    const group = root.current
    if (!state || !group) {
      return
    }
    const y = floorY(state.floor)
    const visible = y !== null && !sim.isHidden(state, worldNow())
    group.visible = visible
    let distance = 0
    if (visible) {
      group.position.set(state.x, y, state.z)
      group.rotation.y = state.heading
      distance = camera.position.distanceTo(group.position)
      budget.report(card.paneKey, distance, pinned)
    }
    // Why: labels are DOM overlays, the costliest part of a crowded floor; only budgeted ones mount.
    const labelled = visible && budget.allows(card.paneKey)
    if (labelled !== shownRef.current) {
      shownRef.current = labelled
      setShown(labelled)
    }
    if (state.bubble !== bubbleRef.current) {
      bubbleRef.current = state.bubble
      setBubble(state.bubble)
    }
    if (!visible) {
      return
    }
    lod.current = characterLod(distance, lod.current, budget.lodDistance, selected)
    // Why: the cap keeps the low tier to the nearest N full rigs (one-frame lag, like labels).
    const simple = lod.current === 'simple' || (!pinned && !budget.allowsFull(card.paneKey))
    if (fullBody.current) {
      fullBody.current.visible = !simple
    }
    if (capsule.current) {
      capsule.current.visible = simple
    }
    if (!simple && rigComplete(rig.current)) {
      const mood =
        card.dotState === 'blocked' ? 'blocked' : card.dotState === 'waiting' ? 'waiting' : 'calm'
      animateRig(rig.current, {
        pose: sim.poseOf(state),
        time: clock.elapsedTime,
        phase,
        mood,
        dt: Math.min(dt, 0.1),
        phone: sim.onPhone(state),
        dims
      })
    }
    if (ring.current) {
      ring.current.scale.setScalar(1 + Math.sin(clock.elapsedTime * 4) * 0.08)
    }
  })

  const set =
    <K extends keyof CharacterRig>(key: K) =>
    (node: CharacterRig[K] | null) => {
      if (node) {
        rig.current[key] = node
      }
    }
  const handleClick = (event: ThreeEvent<MouseEvent>): void => {
    event.stopPropagation()
    // Why: releasing an orbit drag over an agent is not a click on it.
    if (isDragClick(event.delta)) {
      return
    }
    onSelect(card.paneKey)
  }
  const stateColor = STATE_COLORS[card.dotState] ?? STATE_COLORS.idle

  return (
    <group
      ref={root}
      onClick={handleClick}
      onContextMenu={(event) => {
        event.stopPropagation()
        event.nativeEvent.preventDefault()
        onMenu(card.paneKey, event.nativeEvent.clientX, event.nativeEvent.clientY)
      }}
      onPointerOver={(event) => {
        event.stopPropagation()
        onHover(card.paneKey)
      }}
      onPointerOut={() => onHover(null)}
    >
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <circleGeometry args={[0.38, 20]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.18} depthWrite={false} />
      </mesh>
      {selected ? (
        <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
          <ringGeometry args={[0.45, 0.55, 32]} />
          <meshBasicMaterial color="#38bdf8" toneMapped={false} />
        </mesh>
      ) : null}
      <group ref={fullBody}>
        <CharacterBody
          look={look}
          dims={dims}
          role={role}
          stateColor={stateColor}
          expression={faceExpression(card.dotState)}
          scale={scale}
          set={set}
        />
      </group>
      <group ref={capsule} visible={false}>
        <CharacterStandIn look={look} dims={dims} stateColor={stateColor} scale={scale} />
      </group>
      {role === 'pm' ? (
        <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.4, 0.46, 28]} />
          <meshBasicMaterial color="#fbbf24" toneMapped={false} />
        </mesh>
      ) : null}
      {shown ? (
        <>
          <StatusMarker state={card.dotState} />
          <NameTag
            card={card}
            role={role}
            stateColor={stateColor}
            onSelect={onSelect}
            onHover={onHover}
            onMenu={onMenu}
          />
          {bubble ? <SpeechBubble bubble={bubble} /> : null}
        </>
      ) : null}
    </group>
  )
}
