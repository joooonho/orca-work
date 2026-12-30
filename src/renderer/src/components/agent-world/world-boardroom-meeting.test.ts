import { describe, expect, it } from 'vitest'
import { BOARDROOM, insideBoardroom } from '../../../../shared/agent-world-boardroom'
import { buildWorldLayout } from '../../../../shared/agent-world-model'
import { MEETING_ROOMS } from '../../../../shared/agent-world-office-layout'
import { worldTestCard as card } from '../../../../shared/agent-world-test-cards'
import type { DashboardWorldExtras } from '../../../../shared/dashboard-snapshot'
import { residentGoal } from './world-character-goals'
import { meetingErrand } from './world-errands'
import { WorldSimulation } from './world-simulation'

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
  subAgentCards: [],
  roomSends: []
}

describe('boardroom meetings', () => {
  it('seats the chair at the head and uses the boardroom seat facings', () => {
    const chair = meetingErrand(3, BOARDROOM, 0, 'roadmap', 5)!
    expect(chair).toMatchObject({ facing: BOARDROOM.seatFacings[0], say: 'roadmap' })
    expect(chair.destination).toMatchObject({ floor: 3, point: BOARDROOM.seats[0] })
    expect(meetingErrand(3, BOARDROOM, 1, 'roadmap', 5)!.facing).toBe(BOARDROOM.seatFacings[1])
    expect(meetingErrand(3, BOARDROOM, 1, 'roadmap', 5)!.say).toBeUndefined()
    expect(meetingErrand(3, BOARDROOM, BOARDROOM.seats.length, 'x', 5)).toBeNull()
    // Regular rooms keep facing across the table.
    const room = MEETING_ROOMS[0]
    expect(Math.abs(meetingErrand(0, room, 0, 'x', 5)!.facing ?? 0)).toBeCloseTo(Math.PI / 2)
  })

  it('keeps idle and done residents of the top floor out of the boardroom', () => {
    const layout = buildWorldLayout({ cards: [card({ paneKey: 'a', dotState: 'idle' })] })
    const resident = layout.residents[0]
    for (let pick = 0; pick < 24; pick++) {
      const idle = residentGoal(resident, pick, pick, resident.floor)
      expect(insideBoardroom(idle.destination.point)).toBe(false)
      const done = residentGoal(
        { ...resident, card: { ...resident.card, dotState: 'done' } },
        pick,
        pick,
        resident.floor
      )
      expect(insideBoardroom(done.destination.point)).toBe(false)
    }
  })

  it('rides the elevator up to the top-floor boardroom and sits everyone down', () => {
    const sim = new WorldSimulation()
    const layout = buildWorldLayout({
      cards: [card({ paneKey: 'a' }), card({ paneKey: 'b', worktreeId: 'w2', workId: 'work' })],
      world: WORLD
    })
    sim.sync(layout.residents, 0, layout.floors.length)
    const top = sim.topFloor!
    expect(top).toBe(layout.floors.length - 1)
    expect(sim.get('a')!.floor).toBeLessThan(top)
    sim.startMeeting(['a', 'pm'], BOARDROOM, top, 'roadmap', 0)
    let rode = false
    let now = 0
    while (now < 120 && !(sim.get('a')!.bubble && sim.get('a')!.floor === top)) {
      now += 0.1
      sim.update(0.1, now)
      rode ||= sim.get('a')!.ride !== null
    }
    expect(rode).toBe(true)
    for (const id of ['a', 'pm']) {
      for (let t = 0; t < 30 && sim.poseOf(sim.get(id)!) !== 'sit-relax'; t++) {
        now += 0.1
        sim.update(0.1, now)
      }
      const c = sim.get(id)!
      expect(c.floor).toBe(top)
      expect(insideBoardroom(c)).toBe(true)
    }
    expect(sim.get('a')!.bubble?.text).toBe('roadmap')
  })
})
