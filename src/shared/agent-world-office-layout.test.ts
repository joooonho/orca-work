import { describe, expect, it } from 'vitest'
import {
  CORRIDOR_Z,
  deskDestination,
  deskSeat,
  ELEVATOR_LOBBY,
  LOUNGE_SPOTS,
  loungeDestination,
  planRoute
} from './agent-world-office-layout'

describe('office layout', () => {
  it('faces each chair toward its desk', () => {
    const north = deskSeat(0, 0)
    const south = deskSeat(0, 2)
    expect(north.facing).toBe(0)
    expect(south.facing).toBe(Math.PI)
    expect(north.seat.z).toBeLessThan(south.seat.z)
    expect(north.stand.z).toBeLessThan(north.seat.z)
  })

  it('routes desk → lounge through the corridor on the same floor', () => {
    const seat = deskSeat(3, 1)
    const route = planRoute(deskDestination(0, seat, 'seat'), loungeDestination(0, LOUNGE_SPOTS[0]))
    expect(route.every((p) => p.floor === 0)).toBe(true)
    expect(route.some((p) => p.z === CORRIDOR_Z)).toBe(true)
    expect(route.at(-1)).toMatchObject({ x: LOUNGE_SPOTS[0].x, z: LOUNGE_SPOTS[0].z })
  })

  it('rides the elevator when changing floors', () => {
    const route = planRoute(
      deskDestination(0, deskSeat(0, 0), 'seat'),
      deskDestination(2, deskSeat(1, 0), 'visitor')
    )
    const ride = route.findIndex((p, i) => i > 0 && p.floor !== route[i - 1].floor)
    expect(ride).toBeGreaterThan(0)
    expect(route[ride - 1]).toMatchObject({ floor: 0, ...ELEVATOR_LOBBY })
    expect(route[ride]).toMatchObject({ floor: 2, ...ELEVATOR_LOBBY })
  })
})
