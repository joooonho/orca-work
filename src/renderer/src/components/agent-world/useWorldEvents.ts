import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { MEETING_ROOMS, PM_MEETING_ROOM_INDEX } from '../../../../shared/agent-world-office-layout'
import { BOARDROOM } from '../../../../shared/agent-world-boardroom'
import type { TimelineEvent, WorldTimeline } from './world-timeline'
import { worldNow, type WorldSimulation } from './world-simulation'

/** Everything that makes characters move, minus status changes (those come from cards). */
export type WorldEvent = Exclude<TimelineEvent, { kind: 'status' }>

export function applyWorldEvent(sim: WorldSimulation, event: WorldEvent, now: number): void {
  switch (event.kind) {
    case 'message':
      sim.startConversation(event.from, event.to, event.text, event.reply, now, event.call)
      return
    case 'meeting':
      if (event.room === 'boardroom') {
        // Why: executives ride up to the top-floor boardroom whatever floor the chair is on.
        sim.startMeeting(event.ids, BOARDROOM, sim.topFloor, event.topic, now)
      } else {
        sim.startMeeting(event.ids, MEETING_ROOMS[PM_MEETING_ROOM_INDEX], null, event.topic, now)
      }
      return
    case 'room-post':
      sim.startRoomPost(event.id, event.text, now)
  }
}

/**
 * The world event bus: every event is recorded for the day replay and, while
 * live, acted out by the simulation. `version` changes whenever the timeline grows.
 */
export function useWorldEvents(
  sim: WorldSimulation,
  timeline: WorldTimeline,
  live: boolean
): { dispatch: (event: WorldEvent) => void; version: number; touch: () => void } {
  const [version, touch] = useReducer((v: number) => v + 1, 0)
  const liveRef = useRef(live)
  useEffect(() => {
    liveRef.current = live
  }, [live])
  const dispatch = useCallback(
    (event: WorldEvent) => {
      timeline.record(Date.now(), event)
      if (liveRef.current) {
        applyWorldEvent(sim, event, worldNow())
      }
      touch()
    },
    [sim, timeline]
  )
  return { dispatch, version, touch }
}

export type ReplayState = { t: number; playing: boolean; speed: number }

export const REPLAY_SPEEDS = [10, 60, 300] as const
const REPLAY_TICK_MS = 250

/**
 * Day replay: a playhead over the timeline. While playing, events the playhead
 * passes are handed to `onEvents` (acted out again); status changes are read
 * by the caller through `timeline.statusesAt(replay.t)`. null = live.
 */
export function useWorldReplay(
  timeline: WorldTimeline,
  onEvents: (events: WorldEvent[]) => void
): {
  replay: ReplayState | null
  enter: () => void
  seek: (t: number) => void
  togglePlay: () => void
  cycleSpeed: () => void
  goLive: () => void
} {
  const [replay, setReplay] = useState<ReplayState | null>(null)
  const onEventsRef = useRef(onEvents)
  useEffect(() => {
    onEventsRef.current = onEvents
  })
  const playing = replay?.playing ?? false
  useEffect(() => {
    if (!playing) {
      return
    }
    const timer = window.setInterval(() => {
      setReplay((current) => {
        if (!current) {
          return current
        }
        const end = timeline.end ?? current.t
        const next = Math.min(end, current.t + REPLAY_TICK_MS * current.speed)
        const events = timeline
          .between(current.t, next)
          .map((entry) => entry.event)
          .filter((event): event is WorldEvent => event.kind !== 'status')
        if (events.length > 0) {
          // Why: deferred so the simulation is never driven from inside a state updater.
          queueMicrotask(() => onEventsRef.current(events))
        }
        return { ...current, t: next, playing: next < end }
      })
    }, REPLAY_TICK_MS)
    return () => window.clearInterval(timer)
  }, [playing, timeline])

  return {
    replay,
    enter: () =>
      setReplay({ t: timeline.start ?? Date.now(), playing: true, speed: REPLAY_SPEEDS[1] }),
    seek: (t) =>
      setReplay((r) => ({ t, playing: r?.playing ?? false, speed: r?.speed ?? REPLAY_SPEEDS[1] })),
    togglePlay: () => setReplay((r) => (r ? { ...r, playing: !r.playing } : r)),
    cycleSpeed: () =>
      setReplay((r) => {
        if (!r) {
          return r
        }
        const i = REPLAY_SPEEDS.indexOf(r.speed as (typeof REPLAY_SPEEDS)[number])
        return { ...r, speed: REPLAY_SPEEDS[(i + 1) % REPLAY_SPEEDS.length] }
      }),
    goLive: () => setReplay(null)
  }
}
