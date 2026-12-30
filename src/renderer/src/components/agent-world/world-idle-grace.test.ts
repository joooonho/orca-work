import { describe, expect, it } from 'vitest'
import { buildWorldLayout } from '../../../../shared/agent-world-model'
import { deskSeat, LOUNGE } from '../../../../shared/agent-world-office-layout'
import { worldTestCard as card } from '../../../../shared/agent-world-test-cards'
import {
  DEMO_IDLE_GRACE_MS,
  IDLE_GRACE_MS,
  replaySince,
  restBeat,
  restStage,
  restStages,
  restStagesKey,
  RestTracker
} from './world-idle-grace'
import { WorldTimeline } from './world-timeline'
import { WorldSimulation } from './world-simulation'

const MIN = 60_000
const NONE = new Map<string, number>()

function run(sim: WorldSimulation, from: number, seconds: number): number {
  let now = from
  for (let i = 0; i < seconds * 10; i++) {
    now += 0.1
    sim.update(0.1, now)
  }
  return now
}

describe('idle grace timer', () => {
  it('walks a finished agent through done screen, screensaver, coffee, then lounge', () => {
    const at = (minutes: number): string =>
      restStage('done', 1_000, 1_000 + minutes * MIN, IDLE_GRACE_MS)
    expect(IDLE_GRACE_MS).toBe(20 * MIN)
    expect(at(0)).toBe('done-screen')
    expect(at(4.9)).toBe('done-screen')
    expect(at(5)).toBe('screensaver')
    expect(at(10)).toBe('coffee-trip')
    expect(at(12)).toBe('screensaver')
    expect(at(19.9)).toBe('screensaver')
    expect(at(20)).toBe('lounge')
  })

  it('gives stale idle sessions the screensaver but no ✅', () => {
    expect(restStage('idle', 1_000, 1_000, IDLE_GRACE_MS)).toBe('screensaver')
    expect(restStage('idle', 1_000, 1_000 + 21 * MIN, IDLE_GRACE_MS)).toBe('lounge')
  })

  it('never moves attention states or working agents', () => {
    for (const state of ['working', 'waiting', 'blocked'] as const) {
      expect(restStage(state, 1, 1 + 60 * MIN, IDLE_GRACE_MS)).toBe('active')
    }
  })

  it('treats a missing timestamp as already rested', () => {
    expect(restStage('done', 0, Date.now(), IDLE_GRACE_MS)).toBe('lounge')
  })

  it('compresses the grace in demo mode', () => {
    expect(DEMO_IDLE_GRACE_MS).toBe(20_000)
    expect(restStage('done', 0.5, 19_000, DEMO_IDLE_GRACE_MS)).not.toBe('lounge')
    expect(restStage('done', 1, 21_000, DEMO_IDLE_GRACE_MS)).toBe('lounge')
  })

  it('keeps the timer across remounts because it is measured from the snapshot timestamp', () => {
    const finished = {
      paneKey: 'a',
      card: card({ paneKey: 'a', dotState: 'done', stateChangedAt: 1_000 })
    }
    const now = 1_000 + 21 * MIN
    const first = restStages([finished], now, IDLE_GRACE_MS, new RestTracker().activityMap())
    // A fresh tracker (remount / reopened popout) knows nothing, yet reaches the same stage.
    const second = restStages([finished], now, IDLE_GRACE_MS, new RestTracker().activityMap())
    expect(first.get('a')).toBe('lounge')
    expect(second.get('a')).toBe('lounge')
    expect(restStagesKey(first)).toBe(restStagesKey(second))
  })

  it('cancels the grace on in-world activity and on status changes', () => {
    let clock = 1_000 + 30 * MIN
    const tracker = new RestTracker()
    tracker.clock = () => clock
    const finished = {
      paneKey: 'a',
      card: card({ paneKey: 'a', dotState: 'done', stateChangedAt: 1_000 })
    }
    tracker.setStages(restStages([finished], clock, IDLE_GRACE_MS, tracker.activityMap()))
    expect(tracker.stageOf('a')).toBe('lounge')
    tracker.noteActivity('a')
    // Back to the desk at once, then the grace starts over from the activity.
    expect(tracker.stageOf('a')).toBe('screensaver')
    expect(restStages([finished], clock, IDLE_GRACE_MS, tracker.activityMap()).get('a')).toBe(
      'done-screen'
    )
    clock += 21 * MIN
    expect(restStages([finished], clock, IDLE_GRACE_MS, tracker.activityMap()).get('a')).toBe(
      'lounge'
    )
    const working = {
      paneKey: 'a',
      card: card({ paneKey: 'a', dotState: 'working', stateChangedAt: clock })
    }
    expect(restStages([working], clock, IDLE_GRACE_MS, NONE).get('a')).toBe('active')
  })

  it('cycles desk beats: lean back, stretch, phone', () => {
    expect(restBeat(1)).toBe('lean')
    expect(restBeat(11)).toBe('stretch')
    expect(restBeat(20)).toBe('phone')
    expect(restBeat(27)).toBe('lean')
  })
})

describe('idle grace replay', () => {
  it('uses the real status start when the replayed status is still the live one', () => {
    const timeline = new WorldTimeline()
    timeline.recordStatuses([{ paneKey: 'a', dotState: 'done' }], 5_000)
    timeline.recordStatuses([{ paneKey: 'b', dotState: 'working' }], 5_000)
    timeline.recordStatuses([{ paneKey: 'b', dotState: 'done' }], 9_000)
    const starts = timeline.statusStartsAt(10_000)
    expect(starts.get('a')).toBe(5_000)
    expect(starts.get('b')).toBe(9_000)
    expect(timeline.statusStartsAt(6_000).has('b')).toBe(true)
    const since = replaySince(
      [
        card({ paneKey: 'a', dotState: 'done', stateChangedAt: 2_000 }),
        card({ paneKey: 'b', dotState: 'working', stateChangedAt: 9_500 })
      ],
      timeline.statusesAt(10_000),
      starts
    )
    expect(since.get('a')).toBe(2_000)
    expect(since.get('b')).toBe(9_000)
  })
})

describe('idle grace in the simulation', () => {
  it('keeps a resting agent at its desk, then sends it to the lounge, and back on activity', () => {
    const sim = new WorldSimulation()
    const done = buildWorldLayout({ cards: [card({ paneKey: 'a', dotState: 'done' })] })
    sim.rest.setStages(new Map([['a', 'done-screen']]))
    sim.sync(done.residents, 0)
    let now = run(sim, 0, 30)
    const seat = deskSeat(0, 0).seat
    expect(sim.get('a')).toMatchObject({ x: seat.x, z: seat.z })
    expect(sim.poseOf(sim.get('a')!)).toBe('sit-rest')

    sim.rest.setStages(new Map([['a', 'lounge']]))
    now = run(sim, now, 40)
    expect(sim.get('a')!.z).toBeLessThan(LOUNGE.maxZ)

    sim.rest.noteActivity('a')
    run(sim, now, 40)
    expect(sim.get('a')).toMatchObject({ x: seat.x, z: seat.z })
  })
})
