import { describe, expect, it } from 'vitest'
import { buildWorldLayout } from '../../../../shared/agent-world-model'
import { worldTestCard as card } from '../../../../shared/agent-world-test-cards'
import type { DashboardWorldExtras } from '../../../../shared/dashboard-snapshot'
import {
  agentMenuItems,
  emptyDeskAt,
  normalizeInstruction,
  occupiedSeats,
  toAgentWorldCommand
} from './world-commands'

const live = card({ paneKey: 'a', ptyId: 'pty-a', leafId: 'leaf-a', tabId: 'tab-a' })
const closed = card({ paneKey: 'b', dotState: 'done', bucket: 'idle' })
const sub = card({ paneKey: 'sub', parentPaneKey: 'a' })
const WORLD: DashboardWorldExtras = {
  works: [],
  sessionCards: [],
  subAgentCards: [sub],
  roomSends: []
}
const layout = buildWorldLayout({ cards: [live, closed], world: WORLD })
const resident = (id: string) => layout.residents.find((r) => r.paneKey === id)!
const enabled = (id: string, demo = false) =>
  Object.fromEntries(agentMenuItems(resident(id), demo).map((item) => [item.id, item.enabled]))

describe('agent command menu', () => {
  it('offers every command for a running agent with a live pane', () => {
    expect(enabled('a')).toEqual({ instruct: true, reveal: true, monitor: true, interrupt: true })
  })

  it('disables terminal commands without a pane, and interrupt when nothing runs', () => {
    expect(enabled('b')).toEqual({ instruct: false, reveal: true, monitor: true, interrupt: false })
    const items = agentMenuItems(resident('sub'), false)
    expect(items.find((i) => i.id === 'instruct')).toMatchObject({
      enabled: false,
      reason: 'subAgent'
    })
    expect(items.find((i) => i.id === 'reveal')?.enabled).toBe(false)
  })

  it('in demo mode acts on demo agents but never opens Orca', () => {
    expect(enabled('b', true)).toEqual({
      instruct: true,
      reveal: false,
      monitor: true,
      interrupt: false
    })
  })
})

describe('command wiring', () => {
  it('maps requests to relayed commands addressed by worktree, tab and pane', () => {
    const target = { worktreeId: 'wt-a', tabId: 'tab-a', leafId: 'leaf-a' }
    expect(
      toAgentWorldCommand(
        { kind: 'send-instruction', paneKey: 'a', text: '  ship it ' },
        layout.residents
      )
    ).toEqual({ kind: 'send-instruction', target, text: 'ship it' })
    expect(toAgentWorldCommand({ kind: 'interrupt', paneKey: 'a' }, layout.residents)).toEqual({
      kind: 'interrupt',
      target
    })
    expect(toAgentWorldCommand({ kind: 'start-session', worktreeId: 'wt-a' }, [])).toEqual({
      kind: 'start-session',
      worktreeId: 'wt-a',
      agent: 'claude'
    })
  })

  it('refuses agents without a terminal and empty instructions', () => {
    expect(toAgentWorldCommand({ kind: 'interrupt', paneKey: 'b' }, layout.residents)).toBeNull()
    expect(
      toAgentWorldCommand({ kind: 'interrupt', paneKey: 'ghost' }, layout.residents)
    ).toBeNull()
    expect(
      toAgentWorldCommand({ kind: 'send-instruction', paneKey: 'a', text: ' ' }, layout.residents)
    ).toBeNull()
    expect(normalizeInstruction('x'.repeat(4_001))).toBeNull()
  })
})

describe('empty desks', () => {
  it('finds a free seat in a worktree pod and ignores occupied seats', () => {
    const a = resident('a')
    expect(occupiedSeats(layout).has(`${a.floor}:${a.podIndex}:${a.seatIndex}`)).toBe(true)
    expect(emptyDeskAt(layout, a.floor, a.podIndex, a.seatIndex)).toBeNull()
    expect(emptyDeskAt(layout, a.floor, a.podIndex, 3)).toMatchObject({
      worktreeId: 'wt-a',
      label: 'alpha · main'
    })
  })

  it('offers nothing outside project pods', () => {
    expect(emptyDeskAt(layout, 0, 5, 0)).toBeNull()
    expect(emptyDeskAt(layout, 9, 0, 0)).toBeNull()
  })
})
