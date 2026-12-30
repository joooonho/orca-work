import { describe, expect, it } from 'vitest'
import { AgentWorldDemo } from './agent-world-demo'
import { applyDemoCommand } from './agent-world-demo-commands'
import { InstructionFeed, INSTRUCTION_SECONDS } from './world-instructions'
import { buildWorldLayout } from '../../../../shared/agent-world-model'
import { WorldSimulation } from './world-simulation'

function cardOf(demo: AgentWorldDemo, id: string) {
  const { cards, world } = demo.snapshot()
  return [...cards, ...world.sessionCards, ...world.subAgentCards].find((c) => c.paneKey === id)
}

describe('demo commands', () => {
  it('puts an instructed demo agent to work on the instruction', () => {
    const demo = new AgentWorldDemo(0)
    expect(
      applyDemoCommand(demo, { kind: 'send-instruction', paneKey: 'yuna', text: '리뷰 반영' }, 5)
    ).toBe(true)
    expect(cardOf(demo, 'yuna')).toMatchObject({
      dotState: 'working',
      task: '리뷰 반영',
      lastUserMessage: '리뷰 반영'
    })
  })

  it('interrupts a demo agent and starts new sessions only in known demo worktrees', () => {
    const demo = new AgentWorldDemo(0)
    applyDemoCommand(demo, { kind: 'interrupt', paneKey: 'yuna' }, 5)
    expect(cardOf(demo, 'yuna')?.dotState).toBe('idle')

    const before = demo.snapshot().cards.length
    expect(applyDemoCommand(demo, { kind: 'start-session', worktreeId: 'wt:push:main' }, 6)).toBe(
      true
    )
    const added = demo.snapshot().cards.filter((c) => c.worktreeId === 'wt:push:main')
    expect(demo.snapshot().cards).toHaveLength(before + 1)
    expect(added.some((c) => c.agentType === 'claude' && c.paneKey.startsWith('demo-new:'))).toBe(
      true
    )
    expect(applyDemoCommand(demo, { kind: 'start-session', worktreeId: 'real-worktree' }, 6)).toBe(
      false
    )
  })
})

describe('instruction feedback', () => {
  it('shows the instruction from the user and makes the target turn and nod', () => {
    const sim = new WorldSimulation()
    const demo = new AgentWorldDemo(0)
    sim.sync(buildWorldLayout(demo.snapshot()).residents, 0)
    const feed = new InstructionFeed()
    feed.show(sim, 'yuna', 'run the tests', 10)
    expect(feed.current(11)).toMatchObject({ paneKey: 'yuna', text: 'run the tests' })
    expect(sim.get('yuna')!.bubble).toMatchObject({ text: '👍', kind: 'talk' })
    expect(sim.get('yuna')!.look?.until).toBe(10 + INSTRUCTION_SECONDS)
    expect(feed.current(10 + INSTRUCTION_SECONDS + 0.1)).toBeNull()
  })
})
