import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { WorldResident } from '../../../../shared/agent-world-model'
import type { DashboardCard } from '../../../../shared/dashboard-snapshot'
import type { WorldTimeline } from './world-timeline'
import { worldNow, type WorldSimulation } from './world-simulation'
import {
  DEMO_IDLE_GRACE_MS,
  IDLE_GRACE_MS,
  replaySince,
  restStages,
  restStagesKey,
  type RestStage
} from './world-idle-grace'

/** How often stages are re-checked; transitions are minutes apart live, seconds in the demo. */
const REFRESH_MS = 1000

type Options = {
  sim: WorldSimulation
  residents: readonly WorldResident[]
  /** Live (not replayed) cards, for replay's "same stretch as now" timestamp check. */
  liveCards: readonly DashboardCard[]
  demo: boolean
  /** Replay playhead (wall ms), or null when live. */
  replayAt: number | null
  timeline: WorldTimeline
}

/**
 * Grace-period stage per agent, pushed into the simulation before it routes
 * anyone. State only changes when some agent changes stage, so the scene
 * doesn't re-render every refresh.
 */
export function useRestStages({
  sim,
  residents,
  liveCards,
  demo,
  replayAt,
  timeline
}: Options): ReadonlyMap<string, RestStage> {
  // Why: demo cards are stamped on the performance clock; shift them onto the wall clock.
  const demoOffset = useMemo(() => Date.now() - worldNow() * 1000, [])
  const offset = demo ? demoOffset : 0
  const graceMs = demo ? DEMO_IDLE_GRACE_MS : IDLE_GRACE_MS
  const compute = (): Map<string, RestStage> => {
    const shift = <T extends Pick<DashboardCard, 'stateChangedAt' | 'finishedAt'>>(card: T): T =>
      offset === 0
        ? card
        : {
            ...card,
            stateChangedAt: card.stateChangedAt ? card.stateChangedAt + offset : 0,
            finishedAt: card.finishedAt === null ? null : card.finishedAt + offset
          }
    const nowMs = replayAt ?? Date.now()
    const override =
      replayAt === null
        ? undefined
        : replaySince(
            liveCards.map(shift),
            timeline.statusesAt(replayAt),
            timeline.statusStartsAt(replayAt)
          )
    const inputs = residents.map((r) => ({ paneKey: r.paneKey, card: shift(r.card) }))
    return restStages(inputs, nowMs, graceMs, sim.rest.activityMap(), override)
  }
  const computeRef = useRef(compute)
  computeRef.current = compute
  const replayRef = useRef(replayAt)
  replayRef.current = replayAt
  const [stages, setStages] = useState(compute)
  const keyRef = useRef(restStagesKey(stages))
  const refresh = useCallback(() => {
    const next = computeRef.current()
    // Why: in-world activity is stamped on the same clock the stages are measured on.
    sim.rest.clock = () => replayRef.current ?? Date.now()
    sim.rest.setStages(next)
    const key = restStagesKey(next)
    if (key !== keyRef.current) {
      keyRef.current = key
      setStages(next)
    }
  }, [sim])
  // Why: runs before the caller's sim.sync effect, so finished agents are seated on first sight.
  useEffect(refresh, [refresh, residents, liveCards, offset, graceMs, replayAt, timeline])
  useEffect(() => {
    const timer = window.setInterval(refresh, REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [refresh])
  return stages
}
