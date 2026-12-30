import { describe, expect, it } from 'vitest'
import { buildWorldLayout } from '../../../../shared/agent-world-model'
import { worldTestCard as card } from '../../../../shared/agent-world-test-cards'
import { CALL_TALK_SECONDS, MAX_RING_SECONDS, RING_SECONDS } from './world-phone-calls'
import { WorldSimulation } from './world-simulation'

function step(sim: WorldSimulation, from: number, seconds: number): number {
  let now = from
  for (let i = 0; i < Math.round(seconds * 10); i++) {
    now += 0.1
    sim.update(0.1, now)
  }
  return now
}

function office(): WorldSimulation {
  const sim = new WorldSimulation()
  const layout = buildWorldLayout({
    cards: [card({ paneKey: 'a' }), card({ paneKey: 'b' }), card({ paneKey: 'c' })]
  })
  sim.sync(layout.residents, 0, layout.floors.length)
  return sim
}

describe('phone calls', () => {
  it('phones instead of dropping the message when the sender is busy', () => {
    const sim = office()
    expect(sim.startRoomPost('a', '📨 #dev', 0)).toBe(true)
    const errand = sim.get('a')!.errand!.key
    expect(sim.startConversation('a', 'b', 'build is green', '👍', 0)).toBe(true)
    // The sender keeps its errand; the callee's desk phone rings.
    expect(sim.get('a')!.errand!.key).toBe(errand)
    let now = step(sim, 0, 0.1)
    expect(sim.ringingPhones()).toHaveLength(1)
    expect(sim.onPhone(sim.get('a')!)).toBe(true)
    expect(sim.get('a')!.bubble).toMatchObject({ text: '📞 build is green', kind: 'phone' })
    expect(sim.onPhone(sim.get('b')!)).toBe(false)

    now = step(sim, now, RING_SECONDS + 0.2)
    expect(sim.ringingPhones()).toHaveLength(0)
    expect(sim.onPhone(sim.get('b')!)).toBe(true)
    expect(sim.get('b')!.bubble).toMatchObject({ text: '👍', kind: 'phone' })

    step(sim, now, CALL_TALK_SECONDS + 0.5)
    expect(sim.onPhone(sim.get('a')!)).toBe(false)
    expect(sim.onPhone(sim.get('b')!)).toBe(false)
  })

  it('turns a reply to a recent message into a call instead of a second desk visit', () => {
    const sim = office()
    sim.startConversation('a', 'b', 'please fix the tests', '👍', 0)
    expect(sim.get('a')!.errand).not.toBeNull()
    const now = step(sim, 0, 60)
    expect(sim.get('a')!.errand).toBeNull()
    sim.startConversation('b', 'a', 'tests fixed', '✅', now)
    expect(sim.get('b')!.errand).toBeNull()
    step(sim, now, 0.1)
    expect(sim.ringingPhones()).toHaveLength(1)
    expect(sim.get('b')!.bubble?.kind).toBe('phone')
  })

  it('places explicit calls, keeps a free sender at its desk, and waits for a busy callee', () => {
    const sim = office()
    sim.startRoomPost('b', '📨 #dev', 0)
    sim.startConversation('a', 'b', 'done', '✅', 0, true)
    expect(sim.get('a')!.errand).toBeNull()
    // Callee is walking to the messenger board, so it keeps ringing past the usual ring time.
    let now = step(sim, 0, RING_SECONDS + 1)
    expect(sim.ringingPhones()).toHaveLength(1)
    // It picks up once free, or in place after the longest ring: the event is never dropped.
    now = step(sim, now, MAX_RING_SECONDS)
    expect(sim.ringingPhones()).toHaveLength(0)
    expect(sim.get('b')!.bubble).toMatchObject({ text: '✅', kind: 'phone' })
  })

  it('queues a second call on a busy line and rings it after the first ends', () => {
    const sim = office()
    sim.startConversation('a', 'b', 'one', '👍', 0, true)
    sim.startConversation('c', 'b', 'two', '👀', 0, true)
    let now = step(sim, 0, 0.1)
    expect(sim.ringingPhones()).toHaveLength(1)
    expect(sim.onPhone(sim.get('c')!)).toBe(false)
    now = step(sim, now, RING_SECONDS + CALL_TALK_SECONDS + 1)
    expect(sim.onPhone(sim.get('c')!)).toBe(true)
    step(sim, now, RING_SECONDS + 0.2)
    expect(sim.get('b')!.bubble?.text).toBe('👀')
  })
})
