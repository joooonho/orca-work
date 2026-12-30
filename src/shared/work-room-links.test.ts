import { describe, expect, it } from 'vitest'
import { matchRoomsByName } from './work-room-links'

const rooms = [
  { ref: 'group-1', label: '샘플 결제 포털 TF' },
  { ref: 'group-2', label: '샘플 결제 포털 운영' },
  { ref: 'direct-3', label: 'Park Jihun' }
]

describe('matchRoomsByName', () => {
  it('prefers an exact name, ignoring case, spacing, and Unicode form', () => {
    expect(matchRoomsByName(rooms, '  샘플 결제   포털 tf ').map((room) => room.ref)).toEqual([
      'group-1'
    ])
    expect(matchRoomsByName(rooms, 'park jihun'.normalize('NFD')).map((room) => room.ref)).toEqual([
      'direct-3'
    ])
    // Why: the decomposed Hangul of a pasted name must still match the composed label.
    expect(matchRoomsByName(rooms, '샘플 결제 포털 운영'.normalize('NFD'))).toHaveLength(1)
  })

  it('falls back to names containing the query, and never matches a ref or a blank query', () => {
    expect(matchRoomsByName(rooms, '포털').map((room) => room.ref)).toEqual(['group-1', 'group-2'])
    expect(matchRoomsByName(rooms, 'group-1')).toEqual([])
    expect(matchRoomsByName(rooms, '   ')).toEqual([])
  })
})
