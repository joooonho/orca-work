import { describe, expect, it } from 'vitest'
import { buildWorldLayout } from '../../../../shared/agent-world-model'
import { worldTestCard as card } from '../../../../shared/agent-world-test-cards'
import type { WorldFloor } from '../../../../shared/agent-world-model'
import {
  attentionQueue,
  defaultFloor,
  facadeAlert,
  floorAttention,
  floorMode,
  isDragClick,
  nextAttention,
  resolveFloorView,
  stepFloor
} from './world-floor-nav'

function floors(...specs: { kind: 'work' | 'common'; pm?: boolean }[]): WorldFloor[] {
  return specs.map((s, index) => ({
    index,
    kind: s.kind,
    label: `F${index}`,
    color: null,
    hasPmOffice: Boolean(s.pm),
    pods: []
  }))
}

describe('floor navigation', () => {
  it('opens the selected floor, closes floors below and lifts floors above', () => {
    expect([0, 1, 2].map((f) => floorMode(f, 1))).toEqual(['closed', 'open', 'lifted'])
    expect([0, 1, 2].map((f) => floorMode(f, 'all'))).toEqual(['closed', 'closed', 'closed'])
  })

  it('lands on the first PM floor, then the first Work floor, then the ground', () => {
    expect(
      defaultFloor(floors({ kind: 'common' }, { kind: 'work' }, { kind: 'work', pm: true }))
    ).toBe(2)
    expect(defaultFloor(floors({ kind: 'common' }, { kind: 'work' }))).toBe(1)
    expect(defaultFloor(floors({ kind: 'common' }))).toBe(0)
    expect(defaultFloor([])).toBe(0)
  })

  it('resolves stale or unset views and clamps elevator steps', () => {
    const three = floors({ kind: 'common' }, { kind: 'work', pm: true }, { kind: 'work' })
    expect(resolveFloorView(null, three)).toBe('all')
    expect(resolveFloorView(7, three)).toBe(1)
    expect(resolveFloorView('all', three)).toBe('all')
    expect(stepFloor(2, 1, three)).toBe(2)
    expect(stepFloor(0, -1, three)).toBe(0)
    expect(stepFloor(1, 1, three)).toBe(2)
    expect(stepFloor('all', -1, three)).toBe(1)
  })

  it('counts blocked and waiting agents per home floor', () => {
    const layout = buildWorldLayout({
      cards: [
        card({ paneKey: 'a', dotState: 'blocked' }),
        card({ paneKey: 'b', dotState: 'waiting' }),
        card({ paneKey: 'c', dotState: 'working' })
      ]
    })
    expect(floorAttention(layout.residents).get(0)).toEqual({
      blocked: 1,
      waiting: 1,
      working: 1
    })
    expect(facadeAlert({ blocked: 1, waiting: 2, working: 0 })).toBe('blocked')
    expect(facadeAlert({ blocked: 0, waiting: 2, working: 0 })).toBe('waiting')
    expect(facadeAlert(undefined)).toBeNull()
  })
})

describe('attention cycling', () => {
  const layout = buildWorldLayout({
    cards: [
      card({ paneKey: 'w1', dotState: 'waiting' }),
      card({ paneKey: 'b1', dotState: 'blocked' }),
      card({ paneKey: 'ok', dotState: 'working' }),
      card({ paneKey: 'b2', dotState: 'blocked' })
    ]
  })

  it('visits blocked agents first, then waiting, and wraps around', () => {
    const order: string[] = []
    let current: string | null = null
    for (let i = 0; i < 4; i++) {
      current = nextAttention(layout.residents, current)?.paneKey ?? null
      order.push(current ?? '')
    }
    expect(order).toEqual(['b1', 'b2', 'w1', 'b1'])
  })

  it('starts from the top when the selection is not in the queue and filters by floor', () => {
    expect(nextAttention(layout.residents, 'ok')?.paneKey).toBe('b1')
    expect(nextAttention(layout.residents, null, 5)).toBeNull()
    expect(attentionQueue(layout.residents).map((r) => r.paneKey)).toEqual(['b1', 'b2', 'w1'])
  })
})

describe('isDragClick', () => {
  it('treats small pointer travel as a click and larger travel as a drag', () => {
    expect(isDragClick(0)).toBe(false)
    expect(isDragClick(6)).toBe(false)
    expect(isDragClick(7)).toBe(true)
  })
})
