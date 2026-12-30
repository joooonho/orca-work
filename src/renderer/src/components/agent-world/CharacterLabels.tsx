import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import type * as THREE from 'three'
import type { DashboardCard } from '../../../../shared/dashboard-snapshot'
import { residentDisplayName, type WorldRole } from '../../../../shared/agent-world-model'
import { translate } from '@/i18n/i18n'
import type { CharacterBubble } from './world-simulation'
import { useWorldOccluders } from './world-occluders'

function RoleChip({ role }: { role: WorldRole }): React.JSX.Element | null {
  switch (role) {
    case 'pm':
      return (
        <span className="rounded bg-amber-400 px-1 text-[10px] font-bold text-neutral-900">
          {translate('agentWorld.role.pm', 'PM')}
        </span>
      )
    case 'pm-staff':
      return (
        <span className="rounded bg-amber-200/30 px-1 text-[10px] text-amber-100">
          {translate('agentWorld.role.docBox', 'Docs')}
        </span>
      )
    case 'sub':
      return (
        <span className="rounded bg-violet-400/40 px-1 text-[10px] text-violet-50">
          {translate('agentWorld.role.subShort', 'sub')}
        </span>
      )
    case 'project':
      return null
  }
}

export function StatusMarker({
  state
}: {
  state: DashboardCard['dotState']
}): React.JSX.Element | null {
  const occluders = useWorldOccluders()
  const ref = useRef<THREE.Mesh>(null)
  useFrame(({ clock }) => {
    if (ref.current) {
      ref.current.rotation.y = clock.elapsedTime * 2
      ref.current.position.y = 2.32 + Math.sin(clock.elapsedTime * 3) * 0.06
    }
  })
  if (state === 'blocked') {
    return (
      <mesh ref={ref} position={[0, 2.32, 0]}>
        <octahedronGeometry args={[0.16, 0]} />
        <meshStandardMaterial
          color="#ef4444"
          emissive="#ef4444"
          emissiveIntensity={1.6}
          toneMapped={false}
        />
      </mesh>
    )
  }
  if (state === 'waiting' || state === 'done') {
    return (
      <Html
        occlude={occluders}
        position={[0, 2.35, 0]}
        center
        distanceFactor={14}
        zIndexRange={[20, 0]}
        style={{ pointerEvents: 'none' }}
      >
        <div
          className={`flex size-7 items-center justify-center rounded-full text-[16px] font-bold text-white shadow-lg ${state === 'waiting' ? 'bg-amber-500 animate-bounce' : 'bg-sky-500'}`}
        >
          {state === 'waiting' ? '?' : '✓'}
        </div>
      </Html>
    )
  }
  return null
}

/** Talk = sky, phone call = emerald, status = white. */
const BUBBLE_TONE: Record<CharacterBubble['kind'], { body: string; tail: string }> = {
  talk: { body: 'bg-sky-600 text-white', tail: 'border-t-sky-600' },
  phone: { body: 'bg-emerald-600 text-white', tail: 'border-t-emerald-600' },
  status: { body: 'bg-white text-neutral-900', tail: 'border-t-white' }
}

export function SpeechBubble({ bubble }: { bubble: CharacterBubble }): React.JSX.Element {
  const occluders = useWorldOccluders()
  return (
    <Html
      occlude={occluders}
      position={[0, 2.62, 0]}
      center
      distanceFactor={16}
      zIndexRange={[30, 0]}
      style={{ pointerEvents: 'none' }}
    >
      <div
        className={`relative -translate-y-1/2 w-max max-w-[220px] rounded-2xl px-3 py-1.5 text-[12px] leading-snug shadow-lg ${BUBBLE_TONE[bubble.kind].body}`}
      >
        <span className="line-clamp-3">{bubble.text}</span>
        <span
          className={`absolute left-1/2 top-full -translate-x-1/2 border-x-[6px] border-t-[7px] border-x-transparent ${BUBBLE_TONE[bubble.kind].tail}`}
        />
      </div>
    </Html>
  )
}

/** Clickable name tag: a bigger, steadier click target than a walking body. */
export function NameTag({
  card,
  role,
  stateColor,
  onSelect,
  onHover,
  onMenu
}: {
  card: DashboardCard
  role: WorldRole
  stateColor: string
  onSelect: (paneKey: string) => void
  onHover: (paneKey: string | null) => void
  onMenu: (paneKey: string, x: number, y: number) => void
}): React.JSX.Element {
  const occluders = useWorldOccluders()
  return (
    <Html
      occlude={occluders}
      position={[0, 2.05, 0]}
      center
      distanceFactor={16}
      zIndexRange={[15, 0]}
    >
      <button
        type="button"
        className="flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full bg-neutral-900/75 px-2 py-0.5 text-[11px] font-medium text-white shadow hover:bg-neutral-800"
        // Why: the Html overlay bubbles into the canvas, whose pointer-missed would clear this selection.
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation()
          onSelect(card.paneKey)
        }}
        onContextMenu={(event) => {
          event.preventDefault()
          event.stopPropagation()
          onMenu(card.paneKey, event.clientX, event.clientY)
        }}
        onPointerEnter={() => onHover(card.paneKey)}
        onPointerLeave={() => onHover(null)}
      >
        <span className="size-1.5 rounded-full" style={{ backgroundColor: stateColor }} />
        <RoleChip role={role} />
        {residentDisplayName(card)}
        {card.dotState === 'working' && card.toolName ? (
          <span className="rounded bg-white/20 px-1 text-[10px]">{card.toolName}</span>
        ) : null}
      </button>
    </Html>
  )
}
