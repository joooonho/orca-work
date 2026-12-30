import type { DashboardCard } from '../../../../shared/dashboard-snapshot'

/**
 * Grace period before a finished agent leaves its desk. A just-finished agent
 * stays seated (✅ screen, then a screensaver, one coffee trip) and only moves to
 * the lounge after this long with no new activity.
 */
export const IDLE_GRACE_MS = 20 * 60_000
/** Demo mode compresses the grace so the whole cycle plays out in a few seconds. */
export const DEMO_IDLE_GRACE_MS = 20_000

/** Share of the grace the ✅ "done" screen stays up before the screensaver. */
const DONE_SCREEN_SHARE = 0.25
/** The mid-grace coffee trip, as shares of the grace (e.g. 10–12 min of 20). */
const COFFEE_TRIP = [0.5, 0.6] as const

export type RestStage = 'active' | 'done-screen' | 'screensaver' | 'coffee-trip' | 'lounge'

type RestCard = Pick<DashboardCard, 'dotState' | 'stateChangedAt' | 'finishedAt'>

/**
 * When the current inactive stretch began: the snapshot's own status timestamp
 * (so remounts and reopened popouts keep the timer), pushed later by any
 * in-world activity (a visitor, a call, an instruction) seen since.
 */
export function restSince(card: RestCard, activityMs = 0): number {
  const since = card.stateChangedAt || card.finishedAt || 0
  return Math.max(since, activityMs)
}

/**
 * Where a finished agent is in its grace period. Only `done` and `idle` rest;
 * working, waiting and blocked stay at the desk with their own attention cues.
 */
export function restStage(
  state: DashboardCard['dotState'],
  sinceMs: number,
  nowMs: number,
  graceMs: number
): RestStage {
  if (state !== 'done' && state !== 'idle') {
    return 'active'
  }
  // Why: no timestamp at all means a row from long ago (e.g. retained), so it has rested enough.
  if (sinceMs <= 0) {
    return 'lounge'
  }
  const elapsed = Math.max(0, nowMs - sinceMs)
  if (elapsed >= graceMs) {
    return 'lounge'
  }
  // Why: only a finished task earns the ✅; an idle (stale) session goes straight to the screensaver.
  if (state === 'done' && elapsed < graceMs * DONE_SCREEN_SHARE) {
    return 'done-screen'
  }
  if (elapsed >= graceMs * COFFEE_TRIP[0] && elapsed < graceMs * COFFEE_TRIP[1]) {
    return 'coffee-trip'
  }
  return 'screensaver'
}

export type RestInput = {
  paneKey: string
  card: RestCard
}

/** Rest stage per agent; `sinceOverride` carries replay-time status starts. */
export function restStages(
  residents: readonly RestInput[],
  nowMs: number,
  graceMs: number,
  activity: ReadonlyMap<string, number>,
  sinceOverride?: ReadonlyMap<string, number>
): Map<string, RestStage> {
  const stages = new Map<string, RestStage>()
  for (const { paneKey, card } of residents) {
    const override = sinceOverride?.get(paneKey)
    const since =
      override === undefined
        ? restSince(card, activity.get(paneKey))
        : Math.max(override, activity.get(paneKey) ?? 0)
    stages.set(paneKey, restStage(card.dotState, since, nowMs, graceMs))
  }
  return stages
}

/** Stable content key so callers only re-render when some agent changes stage. */
export function restStagesKey(stages: ReadonlyMap<string, RestStage>): string {
  return [...stages]
    .filter(([, stage]) => stage !== 'active')
    .map(([id, stage]) => `${id}=${stage}`)
    .sort()
    .join('|')
}

export type RestBeat = 'lean' | 'stretch' | 'phone'

const BEAT_CYCLE_SECONDS = 26

/** What a resting agent does at its desk, cycling: lean back, stretch, scroll the phone. */
export function restBeat(time: number): RestBeat {
  const t = ((time % BEAT_CYCLE_SECONDS) + BEAT_CYCLE_SECONDS) % BEAT_CYCLE_SECONDS
  if (t < 10) {
    return 'lean'
  }
  return t < 13 ? 'stretch' : 'phone'
}

/**
 * Replay: when each agent's replayed status began. The timeline records a
 * status the first time the popout sees it, so if that is still the live
 * status, the snapshot's earlier real timestamp wins; otherwise the entry time.
 */
export function replaySince(
  liveCards: readonly (RestCard & { paneKey: string })[],
  replayStates: ReadonlyMap<string, DashboardCard['dotState']>,
  starts: ReadonlyMap<string, number>
): Map<string, number> {
  const since = new Map<string, number>()
  for (const card of liveCards) {
    const at = starts.get(card.paneKey)
    if (at === undefined) {
      continue
    }
    const same = replayStates.get(card.paneKey) === card.dotState
    since.set(
      card.paneKey,
      same && card.stateChangedAt > 0 && card.stateChangedAt <= at ? card.stateChangedAt : at
    )
  }
  return since
}

/** Per-world rest bookkeeping the simulation reads and in-world events write. */
export class RestTracker {
  private stages = new Map<string, RestStage>()
  private readonly activity = new Map<string, number>()
  /** Clock (ms) that card timestamps are on: Date.now live, the demo clock, or the replay playhead. */
  clock: () => number = () => Date.now()

  /** A visitor, call, meeting or instruction: the grace restarts and the agent heads back to its desk. */
  noteActivity(id: string): void {
    this.activity.set(id, this.clock())
    const stage = this.stages.get(id)
    if (stage === 'lounge' || stage === 'coffee-trip') {
      // Why: send them back now; the next stage refresh computes the exact stage.
      this.stages.set(id, 'screensaver')
    }
  }

  activityMap(): ReadonlyMap<string, number> {
    return this.activity
  }

  setStages(stages: Map<string, RestStage>): void {
    this.stages = stages
  }

  /** Unknown agents default to the old instant behaviour (lounge) so callers stay simple. */
  stageOf(id: string): RestStage {
    return this.stages.get(id) ?? 'lounge'
  }
}
