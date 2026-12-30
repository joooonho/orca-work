import { Html } from '@react-three/drei'
import {
  CORE_MAX_X,
  MEETING_ROOMS,
  PM_MEETING_ROOM_INDEX,
  ROOM_BOARD_SPOT
} from '../../../../shared/agent-world-office-layout'
import { translate } from '@/i18n/i18n'
import type { FloorBoards as FloorBoardData } from './world-boards'
import { useWorldOccluders } from './world-occluders'

function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

/**
 * Clickable DOM panel floating in the office; clicks must not reach the canvas.
 * Why: panels float above head height (y≈4) so they clear agent bubbles and room signs.
 */
function BoardPanel({
  position,
  title,
  children
}: {
  position: [number, number, number]
  title: string
  children: React.ReactNode
}): React.JSX.Element {
  const occluders = useWorldOccluders()
  return (
    <Html occlude={occluders} position={position} center distanceFactor={18} zIndexRange={[12, 0]}>
      <div
        className="w-[200px] rounded-lg border border-white/15 bg-neutral-950/85 p-1.5 text-white shadow-xl"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-white/55">
          {title}
        </div>
        <div className="flex flex-col gap-0.5">{children}</div>
      </div>
    </Html>
  )
}

function BoardRow({
  onClick,
  children,
  dot
}: {
  onClick: () => void
  children: React.ReactNode
  dot?: string
}): React.JSX.Element {
  return (
    <button
      type="button"
      className="flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left text-[11px] hover:bg-white/10"
      onClick={(event) => {
        event.stopPropagation()
        onClick()
      }}
    >
      {dot ? (
        <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: dot }} />
      ) : null}
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </button>
  )
}

/**
 * Live previews on the open floor: the meeting room's last meeting, the
 * messenger board's recent posts, and the PM's document-box sessions.
 * Rows reveal the matching agent/doc box in Orca.
 */
export function FloorBoards({
  boards,
  hasPmOffice,
  onReveal
}: {
  boards: FloorBoardData | undefined
  hasPmOffice: boolean
  onReveal: (paneKey: string, target: 'terminal' | 'workspace') => void
}): React.JSX.Element | null {
  if (!boards) {
    return null
  }
  const room = MEETING_ROOMS[PM_MEETING_ROOM_INDEX]
  return (
    <>
      {boards.meeting ? (
        <BoardPanel
          position={[(room.minX + room.maxX) / 2, 4.4, room.minZ]}
          title={translate('agentWorld.boards.meeting', 'Meeting room · last meeting')}
        >
          <BoardRow onClick={() => onReveal(boards.meeting!.convener, 'terminal')}>
            <span className="font-medium">{boards.meeting.topic}</span>
            <span className="text-white/55">
              {` · ${clock(boards.meeting.at)} · ${translate('agentWorld.boards.attendees', '{{count}} people', { count: boards.meeting.size })}`}
            </span>
          </BoardRow>
        </BoardPanel>
      ) : null}
      {hasPmOffice && boards.posts.length > 0 ? (
        <BoardPanel
          position={[CORE_MAX_X + 1.4, 4.0, ROOM_BOARD_SPOT.z + 2.4]}
          title={translate('agentWorld.boards.rooms', 'Messenger rooms · recent posts')}
        >
          {boards.posts.map((post) => (
            <BoardRow key={post.seq} onClick={() => onReveal(post.author, 'workspace')}>
              {post.text}
              <span className="text-white/50">{` · ${clock(post.at)}`}</span>
            </BoardRow>
          ))}
        </BoardPanel>
      ) : null}
    </>
  )
}
