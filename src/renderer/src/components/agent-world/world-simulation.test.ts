import { describe, expect, it } from 'vitest'
import { buildWorldLayout } from '../../../../shared/agent-world-model'
import {
  deskSeat,
  LOUNGE,
  PM_OFFICE,
  ROOM_BOARD_SPOT
} from '../../../../shared/agent-world-office-layout'
import { worldTestCard as card } from '../../../../shared/agent-world-test-cards'
import type { DashboardWorldExtras } from '../../../../shared/dashboard-snapshot'
import { WorldSimulation } from './world-simulation'

function run(sim: WorldSimulation, from: number, seconds: number): number {
  let now = from
  for (let i = 0; i < seconds * 10; i++) {
    now += 0.1
    sim.update(0.1, now)
  }
  return now
}

function runUntil(sim: WorldSimulation, from: number, done: () => boolean): number {
  let now = from
  while (!done() && now < from + 200) {
    now += 0.1
    sim.update(0.1, now)
  }
  return now
}

const WORLD: DashboardWorldExtras = {
  works: [
    {
      id: 'work',
      name: 'Launch',
      color: null,
      documentFolders: [{ id: 'docs', name: 'Docs' }],
      projects: [{ worktreeId: 'w2', repoId: 'r2', repoName: 'beta', worktreeName: 'main' }]
    }
  ],
  sessionCards: [card({ paneKey: 'pm', workId: 'work', folderWorkspaceId: 'docs' })],
  subAgentCards: [card({ paneKey: 'sub', parentPaneKey: 'b' })],
  roomSends: []
}

describe('WorldSimulation', () => {
  it('seats working agents at their desk and sends done agents to the lounge', () => {
    const sim = new WorldSimulation()
    const working = buildWorldLayout({ cards: [card({ paneKey: 'a', lastAgentMessage: 'hi' })] })
    sim.sync(working.residents, 0)
    const seat = deskSeat(0, 0).seat
    expect(sim.get('a')).toMatchObject({ x: seat.x, z: seat.z, bubble: null })
    expect(sim.poseOf(sim.get('a')!)).toBe('sit-type')

    const done = card({ paneKey: 'a', dotState: 'done', lastAgentMessage: 'done!' })
    sim.sync(buildWorldLayout({ cards: [done] }).residents, 1)
    expect(sim.get('a')!.bubble?.text).toBe('done!')
    run(sim, 1, 40)
    const a = sim.get('a')!
    expect(a.z).toBeLessThan(LOUNGE.maxZ)
    expect(a.x).toBeGreaterThan(LOUNGE.minX)
    expect(sim.poseOf(a)).toBe('sit-relax')
  })

  it('walks the sender across floors to the receiver and shows both sides', () => {
    const sim = new WorldSimulation()
    const layout = buildWorldLayout({
      cards: [card({ paneKey: 'a' }), card({ paneKey: 'b', worktreeId: 'w2', workId: 'work' })],
      world: WORLD
    })
    sim.sync(layout.residents, 0)
    expect(sim.startConversation('a', 'b', 'review please', '👍', 0)).toBe(true)
    run(sim, 0, 60)
    // Conversation ended and the sender walked home again.
    expect(sim.get('a')).toMatchObject({ floor: 0, errand: null })

    sim.startConversation('a', 'b', 'again', 'ok', 100)
    runUntil(sim, 100, () => Boolean(sim.get('a')!.bubble))
    expect(sim.get('a')).toMatchObject({ floor: 1, bubble: { text: 'again', kind: 'talk' } })
    expect(sim.get('b')!.bubble).toMatchObject({ text: 'ok', kind: 'talk' })
    expect(sim.poseOf(sim.get('a')!)).toBe('talk')
  })

  it('takes the elevator between floors: doors open, rider hides, steps out upstairs', () => {
    const sim = new WorldSimulation()
    const layout = buildWorldLayout({
      cards: [card({ paneKey: 'a' }), card({ paneKey: 'b', worktreeId: 'w2', workId: 'work' })],
      world: WORLD
    })
    sim.sync(layout.residents, 0)
    sim.startConversation('a', 'b', 'hi', 'ok', 0)
    const boarded = runUntil(sim, 0, () => sim.get('a')!.ride !== null)
    const ride = sim.get('a')!.ride!
    expect(ride).toMatchObject({ fromFloor: 0, toFloor: 1 })
    expect(sim.doorOpenness(0, ride.door, boarded + 0.35)).toBe(1)
    expect(sim.isHidden(sim.get('a')!, ride.hideAt + 0.01)).toBe(true)
    runUntil(sim, boarded, () => sim.get('a')!.floor === 1)
    expect(sim.isHidden(sim.get('a')!, ride.arriveAt + 0.1)).toBe(false)
    expect(sim.doorOpenness(1, ride.door, ride.arriveAt + 0.6)).toBeGreaterThan(0.9)
  })

  it('brings project agents into the PM office and sends the PM to the messenger board', () => {
    const sim = new WorldSimulation()
    const layout = buildWorldLayout({
      cards: [card({ paneKey: 'b', worktreeId: 'w2', workId: 'work' })],
      world: WORLD
    })
    sim.sync(layout.residents, 0)
    // Subs now take a free desk in their parent's pod and type seated.
    expect(sim.poseOf(sim.get('sub')!)).toBe('sit-type')

    sim.startConversation('b', 'pm', 'done!', 'thanks', 0)
    runUntil(sim, 0, () => Boolean(sim.get('b')!.bubble))
    const visitor = sim.get('b')!
    expect(visitor.x).toBeGreaterThan(PM_OFFICE.minX)
    expect(visitor.x).toBeLessThan(PM_OFFICE.maxX)
    expect(visitor.z).toBeLessThan(PM_OFFICE.maxZ)

    expect(sim.startRoomPost('pm', '📨 #dev', 100)).toBe(true)
    runUntil(sim, 100, () => sim.get('pm')!.bubble?.text === '📨 #dev')
    expect(sim.get('pm')).toMatchObject({
      x: ROOM_BOARD_SPOT.x,
      z: ROOM_BOARD_SPOT.z,
      bubble: { text: '📨 #dev' }
    })
  })

  it('ignores conversations with unknown or identical agents and drops removed agents', () => {
    const sim = new WorldSimulation()
    sim.sync(buildWorldLayout({ cards: [card({ paneKey: 'a' })] }).residents, 0)
    expect(sim.startConversation('a', 'a', 'x', 'y', 0)).toBe(false)
    expect(sim.startConversation('a', 'ghost', 'x', 'y', 0)).toBe(false)
    sim.sync([], 1)
    expect(sim.ids()).toEqual([])
  })
})
