import { describe, expect, it } from 'vitest'
import {
  MONITOR_CLOSED,
  monitorCameraShot,
  monitorPanelReducer,
  monitorPanelVisible,
  type MonitorPanelEvent,
  type MonitorPanelState
} from './monitor-panel-state'

function run(events: MonitorPanelEvent[], from: MonitorPanelState = MONITOR_CLOSED) {
  return events.reduce(monitorPanelReducer, from)
}

describe('monitorPanelReducer', () => {
  it('walks closed → flying → expanding → open → collapsing → closed', () => {
    const steps: MonitorPanelEvent[] = [
      { type: 'select', id: 'a' },
      { type: 'arrived' },
      { type: 'expanded' },
      { type: 'close' },
      { type: 'collapsed' }
    ]
    const phases = steps.map((_, i) => run(steps.slice(0, i + 1)).phase)
    expect(phases).toEqual(['flying', 'expanding', 'open', 'collapsing', 'closed'])
  })

  it('swaps content in place when another agent is picked while open', () => {
    const open = run([{ type: 'select', id: 'a' }, { type: 'arrived' }, { type: 'expanded' }])
    expect(monitorPanelReducer(open, { type: 'select', id: 'b' })).toEqual({
      phase: 'open',
      id: 'b'
    })
  })

  it('retargets a flight, cancels it on close, and ignores stray timers', () => {
    const flying = run([
      { type: 'select', id: 'a' },
      { type: 'select', id: 'b' }
    ])
    expect(flying).toEqual({ phase: 'flying', id: 'b' })
    expect(monitorPanelReducer(flying, { type: 'close' })).toEqual(MONITOR_CLOSED)
    expect(monitorPanelReducer(MONITOR_CLOSED, { type: 'arrived' })).toBe(MONITOR_CLOSED)
    expect(monitorPanelReducer(flying, { type: 'collapsed' })).toBe(flying)
  })

  it('reopens by flying again when picked mid-collapse', () => {
    const collapsing = run([{ type: 'select', id: 'a' }, { type: 'arrived' }, { type: 'close' }])
    expect(collapsing.phase).toBe('collapsing')
    expect(monitorPanelReducer(collapsing, { type: 'select', id: 'c' })).toEqual({
      phase: 'flying',
      id: 'c'
    })
  })
})

describe('derived monitor view', () => {
  it('maps phases to camera shots and panel visibility', () => {
    expect(monitorCameraShot('closed')).toBe('free')
    expect(monitorCameraShot('flying')).toBe('close')
    expect(monitorCameraShot('collapsing')).toBe('close')
    expect(monitorCameraShot('open')).toBe('side')
    expect(monitorPanelVisible('flying')).toBe(false)
    expect(monitorPanelVisible('expanding')).toBe(true)
    expect(monitorPanelVisible('collapsing')).toBe(true)
  })
})
