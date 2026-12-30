import { useEffect, useState } from 'react'
import { Building2, ChevronDown, ChevronUp, Moon, Sparkles, Sun, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import type { WorldFloor, WorldHiddenWork } from '../../../../shared/agent-world-model'
import type { DashboardCard } from '../../../../shared/dashboard-snapshot'
import { STATE_COLORS } from './character-appearance'
import { stepFloor, type FloorAttention, type FloorView } from './world-floor-nav'
import { floorDisplayLabel } from './world-floor-label'

type AgentWorldHudProps = {
  floors: readonly WorldFloor[]
  /** LNB Works past the floor cap, listed under "+N more". */
  hiddenWorks?: readonly WorldHiddenWork[]
  floorView: FloorView
  onFloorView: (view: FloorView) => void
  attention: ReadonlyMap<number, FloorAttention>
  onAttention: (floor: number) => void
  cards: readonly DashboardCard[]
  demoActive: boolean
  demoForced: boolean
  stress: boolean
  onToggleStress: () => void
  onToggleDemo: () => void
  night: boolean
  onToggleNight: () => void
}

function stateLabel(state: string): string {
  switch (state) {
    case 'working':
      return translate('agentWorld.state.working', 'Working at desk')
    case 'blocked':
      return translate('agentWorld.state.blocked', 'Blocked')
    case 'waiting':
      return translate('agentWorld.state.waiting', 'Waiting for you')
    case 'done':
      return translate('agentWorld.state.done', 'Done · lounge')
    default:
      return translate('agentWorld.state.idle', 'Idle · coffee')
  }
}

const LEGEND_STATES = ['working', 'blocked', 'waiting', 'done', 'idle'] as const

const PILL =
  // Why: z above drei Html labels (zIndexRange tops out at 30) so signs never cover the HUD.
  'z-40 rounded-lg border border-white/15 bg-neutral-950/70 text-white shadow-lg backdrop-blur-md'

/** Red when someone is blocked, amber when someone only waits on the user. */
function AttentionBadge({
  attention,
  onClick
}: {
  attention?: FloorAttention
  onClick: () => void
}): React.JSX.Element | null {
  const total = attention ? attention.blocked + attention.waiting : 0
  if (!attention || total === 0) {
    return null
  }
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={translate(
        'agentWorld.jumpAttention',
        'Jump to the next agent that needs you (N)'
      )}
      title={translate(
        'agentWorld.attention',
        '{{blocked}} blocked · {{waiting}} waiting on this floor',
        {
          blocked: attention.blocked,
          waiting: attention.waiting
        }
      )}
      className={cn(
        'min-w-4 cursor-pointer rounded-full px-1 text-center text-[10px] font-bold leading-4 tabular-nums hover:ring-2 hover:ring-white/60',
        attention.blocked > 0 ? 'bg-red-500 text-white' : 'bg-amber-400 text-neutral-900'
      )}
    >
      {total}
    </button>
  )
}

/** Slim elevator pill: floor number with up/down; the Work name lives in the top tab bar. */
function FloorElevator({
  floors,
  floorView,
  onFloorView
}: {
  floors: readonly WorldFloor[]
  floorView: FloorView
  onFloorView: (view: FloorView) => void
}): React.JSX.Element {
  const floor = floorView === 'all' ? undefined : floors[floorView]
  const top = floorView !== 'all' && floorView >= floors.length - 1
  const bottom = floorView !== 'all' && floorView <= 0
  return (
    <div
      className={cn(
        'absolute left-3 top-1/2 flex -translate-y-1/2 flex-col items-center gap-0.5 p-1 opacity-60 transition-opacity hover:opacity-100',
        PILL
      )}
    >
      <Button
        size="icon-xs"
        variant="ghost"
        aria-label={translate('agentWorld.floorUp', 'Up a floor')}
        disabled={top}
        className="text-white hover:bg-white/10 hover:text-white"
        onClick={() => onFloorView(stepFloor(floorView, 1, floors))}
      >
        <ChevronUp />
      </Button>
      <span
        className="font-mono text-sm font-bold leading-none text-amber-300 tabular-nums"
        title={floor ? floorDisplayLabel(floor) : undefined}
      >
        {floor ? `${floor.index + 1}F` : '▦'}
      </span>
      <Button
        size="icon-xs"
        variant="ghost"
        aria-label={translate('agentWorld.floorDown', 'Down a floor')}
        disabled={bottom}
        className="text-white hover:bg-white/10 hover:text-white"
        onClick={() => onFloorView(stepFloor(floorView, -1, floors))}
      >
        <ChevronDown />
      </Button>
    </div>
  )
}

const NO_HIDDEN_WORKS: readonly WorldHiddenWork[] = []

/** "+N more": LNB Works that did not get a floor, in LNB order; lit dot = active agents. */
function MoreWorks({ works }: { works: readonly WorldHiddenWork[] }): React.JSX.Element {
  return (
    <details className="relative">
      <summary className="cursor-pointer list-none rounded px-2 py-0.5 text-[12px] text-white/80 hover:bg-white/10">
        {translate('agentWorld.moreWorks', '+{{count}} more', { count: works.length })}
      </summary>
      <div className="absolute right-0 top-full z-20 mt-1 max-h-72 w-72 overflow-y-auto scrollbar-sleek rounded-md border border-white/10 bg-neutral-950/95 p-1.5 shadow-xl">
        <div className="px-1 pb-1 text-[10px] uppercase tracking-wide text-white/50">
          {translate('agentWorld.moreWorksTitle', 'Works without a floor (LNB order)')}
        </div>
        {works.map((work) => (
          <div
            key={work.id}
            className="flex items-center gap-1.5 px-1 py-0.5 text-[11px] text-white"
          >
            <span
              className={cn('size-1.5 shrink-0 rounded-full', !work.active && 'opacity-30')}
              style={{ backgroundColor: work.active ? (work.color ?? '#fbbf24') : '#9ca3af' }}
            />
            <span className="min-w-0 flex-1 truncate" title={work.name}>
              {work.name}
            </span>
          </div>
        ))}
      </div>
    </details>
  )
}

const HINT_MS = 6000

/** Controls hint shows for a few seconds after opening or switching floors, then fades. */
function useHintFade(floorView: FloorView): boolean {
  const [faded, setFaded] = useState(false)
  useEffect(() => {
    setFaded(false)
    const timer = window.setTimeout(() => setFaded(true), HINT_MS)
    return () => window.clearTimeout(timer)
  }, [floorView])
  return faded
}

/** Overlay chrome for the world: floor switcher, toggles, legend, hints. */
export function AgentWorldHud({
  floors,
  hiddenWorks = NO_HIDDEN_WORKS,
  floorView,
  onFloorView,
  attention,
  onAttention,
  cards,
  demoActive,
  demoForced,
  stress,
  onToggleStress,
  onToggleDemo,
  night,
  onToggleNight
}: AgentWorldHudProps): React.JSX.Element {
  const counts = new Map<string, number>()
  for (const card of cards) {
    counts.set(card.dotState, (counts.get(card.dotState) ?? 0) + 1)
  }
  const pill = PILL
  const hintFaded = useHintFade(floorView)
  return (
    <>
      <div className={cn('absolute left-3 top-3 flex items-center gap-3 px-3 py-2', pill)}>
        <Building2 className="size-4 text-sky-300" />
        <div className="flex flex-col leading-tight">
          <span className="text-[13px] font-semibold">
            {translate('agentWorld.title', 'Agent World')}
          </span>
          <span className="text-[11px] text-white/60">
            {translate('agentWorld.subtitle', '{{count}} agents in the office', {
              count: cards.length
            })}
            {demoActive ? ` · ${translate('agentWorld.demoBadge', 'Demo')}` : ''}
          </span>
        </div>
      </div>

      <div className={cn('absolute right-3 top-3 flex items-center gap-1 p-1', pill)}>
        <Button
          size="xs"
          variant="ghost"
          className={cn(
            'text-white hover:bg-white/10 hover:text-white',
            demoForced && 'bg-white/15'
          )}
          onClick={onToggleDemo}
        >
          <Sparkles />
          {translate('agentWorld.demoToggle', 'Demo')}
        </Button>
        {demoActive ? (
          <Button
            size="xs"
            variant="ghost"
            className={cn('text-white hover:bg-white/10 hover:text-white', stress && 'bg-white/15')}
            onClick={onToggleStress}
          >
            <Users />
            {translate('agentWorld.stressToggle', 'Stress ×60')}
          </Button>
        ) : null}
        <Button
          size="xs"
          variant="ghost"
          className="text-white hover:bg-white/10 hover:text-white"
          onClick={onToggleNight}
        >
          {night ? <Sun /> : <Moon />}
          {night ? translate('agentWorld.day', 'Day') : translate('agentWorld.night', 'Night')}
        </Button>
      </div>

      <div
        // Why: up to 16 floors — the tab strip scrolls sideways instead of overflowing the window.
        className={cn(
          'absolute left-1/2 top-3 flex max-w-[min(70vw,1100px)] -translate-x-1/2 items-center gap-1 overflow-x-auto p-1',
          pill
        )}
      >
        <Button
          size="xs"
          variant="ghost"
          className={cn(
            'text-white hover:bg-white/10 hover:text-white',
            floorView === 'all' && 'bg-white/20'
          )}
          onClick={() => onFloorView('all')}
        >
          {translate('agentWorld.allFloors', 'All floors')}
        </Button>
        {floors.map((floor) => (
          <div key={floor.index} className="flex items-center">
            <Button
              size="xs"
              variant="ghost"
              className={cn(
                'max-w-[160px] shrink-0 truncate text-white hover:bg-white/10 hover:text-white',
                floorView === floor.index && 'bg-white/20'
              )}
              onClick={() => onFloorView(floor.index)}
            >
              {floor.color ? (
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: floor.color }}
                />
              ) : null}
              {`${floor.index + 1}F ${floorDisplayLabel(floor)}`}
            </Button>
            {floor.index === floorView ? null : (
              <AttentionBadge
                attention={attention.get(floor.index)}
                onClick={() => onAttention(floor.index)}
              />
            )}
          </div>
        ))}
        {hiddenWorks.length > 0 ? <MoreWorks works={hiddenWorks} /> : null}
      </div>

      <FloorElevator floors={floors} floorView={floorView} onFloorView={onFloorView} />
      {floorView === 'all' ? (
        <div
          className={cn(
            'absolute left-1/2 top-14 -translate-x-1/2 px-3 py-1 text-[11px] text-white/80',
            pill
          )}
        >
          {translate('agentWorld.buildingOverview', 'Whole building · click a floor to enter')}
        </div>
      ) : null}

      {/* Why: a one-line legend; state names show on hover instead of a tall box. */}
      <div className={cn('absolute bottom-3 left-3 flex items-center gap-2.5 px-2.5 py-1.5', pill)}>
        {LEGEND_STATES.map((state) => (
          <span
            key={state}
            title={stateLabel(state)}
            className="flex items-center gap-1 text-[11px] tabular-nums text-white/70"
          >
            <span
              className="size-2 rounded-full"
              style={{ backgroundColor: STATE_COLORS[state] }}
            />
            {counts.get(state) ?? 0}
          </span>
        ))}
      </div>

      <div
        className={cn(
          'absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1.5 text-[11px] text-white/70 transition-opacity duration-700 hover:opacity-100',
          pill,
          hintFaded && 'opacity-0'
        )}
      >
        {translate(
          'agentWorld.hint',
          'Drag to orbit · Right-drag to move sideways or up/down · Scroll to zoom · ↑/↓ change floor · Home for the building · N next agent needing you'
        )}
      </div>
    </>
  )
}
