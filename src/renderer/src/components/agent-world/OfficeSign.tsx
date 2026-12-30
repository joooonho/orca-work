import { Html } from '@react-three/drei'
import { useWorldOccluders } from './world-occluders'

/** Floating label for rooms, pods, and floors; hidden behind other floors' slabs. */
export function OfficeSign({
  text,
  tone,
  distanceFactor = 18
}: {
  text: string
  tone: 'room' | 'team' | 'floor' | 'pm' | 'tag' | 'tag-hot'
  distanceFactor?: number
}): React.JSX.Element {
  const occluders = useWorldOccluders()
  const cls =
    tone === 'tag' || tone === 'tag-hot'
      ? `${tone === 'tag-hot' ? 'bg-amber-400/95 text-neutral-900' : 'bg-neutral-900/80 text-white'} text-[10px] font-semibold leading-tight px-1.5 py-px`
      : tone === 'pm'
        ? 'bg-amber-400/95 text-neutral-900 text-[12px] font-semibold px-2.5 py-0.5'
        : tone === 'floor'
          ? 'bg-neutral-900/85 text-white text-[13px] font-semibold px-2.5 py-1'
          : tone === 'room'
            ? 'bg-white/85 text-neutral-800 text-[11px] font-medium px-2 py-0.5'
            : 'bg-neutral-900/70 text-white text-[11px] font-medium px-2 py-0.5'
  return (
    <Html
      occlude={occluders}
      center
      distanceFactor={distanceFactor}
      zIndexRange={[10, 0]}
      style={{ pointerEvents: 'none' }}
    >
      <div className={`whitespace-nowrap rounded-md shadow-sm backdrop-blur-sm ${cls}`}>{text}</div>
    </Html>
  )
}
