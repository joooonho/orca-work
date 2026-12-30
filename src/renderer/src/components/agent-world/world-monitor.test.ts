import { describe, expect, it } from 'vitest'
import { FLOOR_HEIGHT } from '../../../../shared/agent-world-office-layout'
import type { WorldResident } from '../../../../shared/agent-world-model'
import { worldTestCard } from '../../../../shared/agent-world-test-cards'
import {
  monitorAnchor,
  monitorClosePose,
  monitorSidePose,
  projectMonitorRect
} from './world-monitor'

function resident(role: WorldResident['role'], facing: number, floor = 1): WorldResident {
  return {
    paneKey: `p-${role}`,
    floor,
    role,
    desk: {
      seat: { x: 2, z: 3 },
      stand: { x: 2, z: 2.6 },
      visitor: { x: 2.8, z: 3 },
      aisleX: 1,
      facing
    },
    podIndex: 0,
    seatIndex: 0,
    card: worldTestCard({ paneKey: `p-${role}` })
  }
}

describe('monitorAnchor', () => {
  it('puts a desk monitor in front of the chair along its facing', () => {
    const anchor = monitorAnchor(resident('project', 0))
    expect(anchor.center.x).toBeCloseTo(2)
    expect(anchor.center.z).toBeCloseTo(3.86)
    expect(anchor.center.y).toBeCloseTo(FLOOR_HEIGHT + 1.2)
    const east = monitorAnchor(resident('pm', Math.PI / 2))
    expect(east.center.x).toBeCloseTo(2.86)
    expect(east.center.z).toBeCloseTo(3)
  })

  it('uses the smaller, closer laptop screen for sub-agents', () => {
    const anchor = monitorAnchor(resident('sub', -Math.PI / 2, 0))
    expect(anchor.center.x).toBeCloseTo(1.48)
    expect(anchor.width).toBeLessThan(monitorAnchor(resident('project', 0)).width)
  })
})

describe('monitor camera poses', () => {
  it('frames the screen from behind the chair, close then wider', () => {
    const anchor = monitorAnchor(resident('project', 0))
    const close = monitorClosePose(anchor)
    const side = monitorSidePose(anchor)
    expect(close.camera.z).toBeLessThan(anchor.center.z)
    expect(close.camera.y).toBeGreaterThan(anchor.center.y)
    expect(side.camera.distanceTo(anchor.center)).toBeGreaterThan(
      close.camera.distanceTo(anchor.center)
    )
  })

  it('projects the monitor near the middle of the view at the close pose', () => {
    const anchor = monitorAnchor(resident('project', 0.7))
    const viewport = { width: 1700, height: 1060 }
    const rect = projectMonitorRect(anchor, monitorClosePose(anchor), viewport)
    const cx = rect.left + rect.width / 2
    const cy = rect.top + rect.height / 2
    // Perspective shifts the box centre slightly off the look-at point.
    expect(Math.abs(cx - 850)).toBeLessThan(30)
    expect(Math.abs(cy - 530)).toBeLessThan(30)
    expect(rect.height / viewport.height).toBeGreaterThan(0.25)
    expect(rect.height / viewport.height).toBeLessThan(0.7)
  })
})
