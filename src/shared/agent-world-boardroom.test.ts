import { describe, expect, it } from 'vitest'
import { BOARDROOM, boardroomFloor, insideBoardroom } from './agent-world-boardroom'
import {
  LOUNGE_SPOTS,
  MEETING_ROOMS,
  planRoute,
  roomDestination
} from './agent-world-office-layout'

describe('boardroom plan', () => {
  it('sits on the top floor, clear of the regular meeting rooms', () => {
    expect(boardroomFloor(4)).toBe(3)
    expect(boardroomFloor(0)).toBe(0)
    for (const room of MEETING_ROOMS) {
      expect(room.maxX <= BOARDROOM.minX || room.minX >= BOARDROOM.maxX).toBe(true)
    }
  })

  it('has a facing for every seat and all seats inside the room', () => {
    expect(BOARDROOM.seatFacings).toHaveLength(BOARDROOM.seats.length)
    expect(BOARDROOM.seats.every(insideBoardroom)).toBe(true)
    expect(insideBoardroom(BOARDROOM.door)).toBe(false)
  })

  it('leaves the sofas outside so the top floor still has a lounge', () => {
    const sofas = LOUNGE_SPOTS.filter((s) => s.kind === 'sofa')
    expect(sofas.some(insideBoardroom)).toBe(false)
  })

  it('routes a PM from a lower floor up through the elevator lobby', () => {
    const from = roomDestination(0, { x: -3, z: -2 }, { x: -3, z: -6 })
    const to = roomDestination(3, BOARDROOM.door, BOARDROOM.seats[2])
    const route = planRoute(from, to)
    const floors = route.map((p) => p.floor)
    expect(floors[0]).toBe(0)
    expect(floors.at(-1)).toBe(3)
    expect(route.at(-1)).toMatchObject(BOARDROOM.seats[2])
  })
})
