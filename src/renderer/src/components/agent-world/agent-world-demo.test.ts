import { describe, expect, it } from 'vitest'
import { buildWorldLayout } from '../../../../shared/agent-world-model'
import { AgentWorldDemo } from './agent-world-demo'
import { planWorldEvents, type WorldMeeting } from './orchestration-world-events'

describe('AgentWorldDemo', () => {
  it('mirrors the Work structure: PM sessions, projects, sub-agents, a common agent', () => {
    const { cards, world } = new AgentWorldDemo(0).snapshot()
    expect(world.works.map((w) => w.name)).toHaveLength(2)
    expect(world.sessionCards.every((c) => c.folderWorkspaceId)).toBe(true)
    expect(world.subAgentCards.every((c) => c.parentPaneKey)).toBe(true)
    expect(cards.some((c) => !c.workId)).toBe(true)

    const layout = buildWorldLayout({ cards, world })
    const roles = layout.residents.map((r) => r.role)
    expect(roles.filter((r) => r === 'pm')).toHaveLength(2)
    expect(roles).toContain('pm-staff')
    expect(roles).toContain('sub')
    expect(layout.floors.map((f) => f.kind)).toEqual(['common', 'work', 'work'])
  })

  it('changes statuses and emits conversations, meetings and messenger posts', () => {
    const demo = new AgentWorldDemo(0)
    let changed = false
    const kinds = new Set<string>()
    for (let t = 1; t <= 90; t++) {
      const tick = demo.tick(t)
      changed ||= tick.changed
      tick.events.forEach((e) => kinds.add(e.kind))
    }
    expect(changed).toBe(true)
    expect(kinds).toEqual(new Set(['message', 'meeting', 'room-post']))
  })

  it('has a doc-box session brief both PMs, which plans as a boardroom meeting', () => {
    const demo = new AgentWorldDemo(0)
    const pms = demo.pmIds()
    let exec: WorldMeeting | null = null
    for (let t = 1; t <= 40 && !exec; t++) {
      const messages = demo.tick(t).events.filter((e) => e.kind === 'message')
      exec = planWorldEvents(messages, pms).meetings.find((m) => m.room === 'boardroom') ?? null
    }
    expect(exec).not.toBeNull()
    const ids = (exec as WorldMeeting | null)?.ids ?? []
    expect(pms.has(ids[0] ?? '')).toBe(false)
    expect(new Set(ids.slice(1))).toEqual(pms)
  })

  it('has a worker phone its PM back', () => {
    const demo = new AgentWorldDemo(0)
    const pms = demo.pmIds()
    const calls: { to: string }[] = []
    for (let t = 1; t <= 15; t++) {
      for (const e of demo.tick(t).events) {
        if (e.kind === 'message' && e.call) {
          calls.push(e)
        }
      }
    }
    expect(calls.length).toBeGreaterThan(0)
    expect(calls.every((c) => pms.has(c.to))).toBe(true)
  })

  it('is deterministic for a seed', () => {
    const a = new AgentWorldDemo(0, 3)
    const b = new AgentWorldDemo(0, 3)
    expect(a.tick(30)).toEqual(b.tick(30))
  })
})

describe('stress roster', () => {
  it('fills the office with 60 agents spread over Work and common floors', async () => {
    const { stressRoster } = await import('./agent-world-demo-stress')
    const roster = stressRoster()
    expect(roster).toHaveLength(60)
    const layout = buildWorldLayout(new AgentWorldDemo(0, 7, roster).snapshot())
    expect(layout.residents).toHaveLength(60)
    expect(layout.floors.length).toBeGreaterThanOrEqual(3)
  })
})
