import { describe, expect, it } from 'vitest'
import {
  BOARD_SECONDS,
  doorFront,
  doorOpenness,
  planRide,
  pruneDoorEvents,
  withElevatorDoors
} from './world-elevator'

describe('elevator choreography', () => {
  it('routes riders through the same door on both floors', () => {
    const route = withElevatorDoors(
      [
        { floor: 0, x: 0, z: 0 },
        { floor: 0, x: -8, z: -3 },
        { floor: 2, x: -8, z: -3 },
        { floor: 2, x: 4, z: 1 }
      ],
      1
    )
    const front = doorFront(1)
    expect(route.map((p) => [p.floor, p.x, p.z])).toEqual([
      [0, 0, 0],
      [0, -8, -3],
      [0, front.x, front.z],
      [2, front.x, front.z],
      [2, -8, -3],
      [2, 4, 1]
    ])
  })

  it('hides the rider after the doors close and takes longer for more floors', () => {
    const one = planRide(0, 0, 1, 10)
    const three = planRide(0, 0, 3, 10)
    expect(one.hideAt).toBe(10 + BOARD_SECONDS)
    expect(three.arriveAt).toBeGreaterThan(one.arriveAt)
  })

  it('opens doors for boarding and arrival, then closes them', () => {
    const events = [
      { floor: 0, door: 0, at: 0, kind: 'board' as const },
      { floor: 1, door: 0, at: 2, kind: 'arrive' as const }
    ]
    expect(doorOpenness(events, 0, 0, 0.4)).toBe(1)
    expect(doorOpenness(events, 0, 0, BOARD_SECONDS + 0.01)).toBe(0)
    expect(doorOpenness(events, 1, 0, 2.2)).toBeCloseTo(0.5)
    expect(doorOpenness(events, 1, 0, 3)).toBe(1)
    expect(doorOpenness(events, 1, 0, 5)).toBe(0)
    expect(doorOpenness(events, 1, 1, 3)).toBe(0)
    expect(pruneDoorEvents(events, 4.5)).toHaveLength(1)
  })
})
