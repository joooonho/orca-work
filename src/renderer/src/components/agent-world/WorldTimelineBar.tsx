import { History, Pause, Play, Radio } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import type { ReplayState } from './useWorldEvents'
import type { TimelineEntry } from './world-timeline'

const PILL =
  'z-40 rounded-lg border border-white/15 bg-neutral-950/75 text-white shadow-lg backdrop-blur-md'
const MAX_TICKS = 240
// Why a switch: tick colors are class names, not copy, so keep them out of
// string-keyed objects the localization scanner reads as user text.
function tickColor(kind: TimelineEntry['event']['kind']): string {
  switch (kind) {
    case 'message':
      return 'bg-sky-400'
    case 'meeting':
      return 'bg-violet-400'
    case 'room-post':
      return 'bg-amber-300'
    case 'status':
      return 'bg-white/25'
  }
}

function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })
}

/** Evenly sampled event marks so a busy day still draws at most MAX_TICKS dots. */
function sampleTicks(entries: readonly TimelineEntry[]): TimelineEntry[] {
  const events = entries.filter((e) => e.event.kind !== 'status')
  if (events.length <= MAX_TICKS) {
    return events
  }
  const step = events.length / MAX_TICKS
  return Array.from({ length: MAX_TICKS }, (_, i) => events[Math.floor(i * step)])
}

type WorldTimelineBarProps = {
  entries: readonly TimelineEntry[]
  start: number | null
  end: number | null
  replay: ReplayState | null
  onEnter: () => void
  onSeek: (t: number) => void
  onTogglePlay: () => void
  onCycleSpeed: () => void
  onLive: () => void
}

/** Day replay scrubber; collapsed to a "Replay day" pill while live. */
export function WorldTimelineBar({
  entries,
  start,
  end,
  replay,
  onEnter,
  onSeek,
  onTogglePlay,
  onCycleSpeed,
  onLive
}: WorldTimelineBarProps): React.JSX.Element {
  const live = replay === null
  if (live || start === null || end === null) {
    return (
      <div
        className={cn(
          'absolute bottom-12 left-1/2 flex -translate-x-1/2 items-center gap-2 px-2 py-1',
          PILL
        )}
      >
        <span className="flex items-center gap-1 text-[11px] font-semibold text-red-400">
          <Radio className="size-3.5" />
          {translate('agentWorld.timeline.live', 'Live')}
        </span>
        <Button
          size="xs"
          variant="ghost"
          disabled={entries.length === 0}
          className="text-white hover:bg-white/10 hover:text-white"
          onClick={onEnter}
        >
          <History />
          {translate('agentWorld.timeline.replay', 'Replay day · {{count}} events', {
            count: entries.length
          })}
        </Button>
      </div>
    )
  }
  const span = Math.max(1, end - start)
  return (
    <div
      className={cn(
        'absolute bottom-12 left-1/2 flex w-[640px] -translate-x-1/2 items-center gap-2 px-2 py-1.5',
        PILL
      )}
    >
      <Button
        size="icon-xs"
        variant="ghost"
        aria-label={
          replay.playing
            ? translate('agentWorld.timeline.pause', 'Pause')
            : translate('agentWorld.timeline.play', 'Play')
        }
        className="text-white hover:bg-white/10 hover:text-white"
        onClick={onTogglePlay}
      >
        {replay.playing ? <Pause /> : <Play />}
      </Button>
      <div className="relative flex-1 py-2">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-1.5">
          {sampleTicks(entries).map((entry) => (
            <span
              key={entry.seq}
              className={cn('absolute top-0 h-1.5 w-px', tickColor(entry.event.kind))}
              style={{ left: `${((entry.at - start) / span) * 100}%` }}
            />
          ))}
        </div>
        <Slider
          min={start}
          max={end}
          step={1000}
          value={[Math.min(end, Math.max(start, replay.t))]}
          onValueChange={([t]) => onSeek(t)}
          className="[&_[data-slot=slider-range]]:bg-sky-400 [&_[data-slot=slider-track]]:bg-white/20"
        />
      </div>
      <span className="w-[70px] text-center font-mono text-[11px] tabular-nums text-white/85">
        {clock(replay.t)}
      </span>
      <Button
        size="xs"
        variant="ghost"
        className="w-12 font-mono text-white hover:bg-white/10 hover:text-white"
        onClick={onCycleSpeed}
      >
        ×{replay.speed}
      </Button>
      <Button size="xs" variant="secondary" onClick={onLive}>
        <Radio />
        {translate('agentWorld.timeline.goLive', 'Live')}
      </Button>
    </div>
  )
}
