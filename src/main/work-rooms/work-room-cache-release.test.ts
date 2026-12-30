import { describe, expect, it, vi } from 'vitest'
import {
  connectWorkRoomCacheRelease,
  findReleasedWorkRooms,
  workRoomReleaseCandidates,
  type WorkRoomCacheKey
} from './work-room-cache-release'
import type { WorkRoomAttachmentRelease } from './work-room-attachments'
import { linkedRoom } from './work-room-test-doubles'

const A = linkedRoom('direct-2291', 'buddy:1234')
const B = linkedRoom('group-88123', 'room:5678')

describe('workRoomReleaseCandidates', () => {
  it('releases every room of a Work that just completed', () => {
    expect(
      workRoomReleaseCandidates(
        { status: 'in-progress', linkedSources: [A, B] },
        { status: 'completed', linkedSources: [A, B] }
      )
    ).toEqual([A, B, A, B])
  })

  it('releases only the rooms an edit unlinked', () => {
    expect(
      workRoomReleaseCandidates(
        { status: 'in-progress', linkedSources: [A, B] },
        { status: 'in-progress', linkedSources: [B] }
      )
    ).toEqual([A])
  })

  it('releases nothing for other status changes or a reopened Work', () => {
    for (const [before, after] of [
      ['in-progress', 'on-hold'],
      ['pending', 'in-progress'],
      ['completed', 'in-progress'],
      ['completed', 'completed']
    ] as const) {
      expect(
        workRoomReleaseCandidates(
          { status: before, linkedSources: [A] },
          { status: after, linkedSources: [A] }
        )
      ).toEqual([])
    }
  })
})

describe('findReleasedWorkRooms', () => {
  it('keeps a room another unfinished Work still links, whatever its status', () => {
    for (const status of ['in-progress', 'pending', 'on-hold', undefined] as const) {
      expect(
        findReleasedWorkRooms([A, B], [{ status, linkedSources: [{ ...A, ref: 'x-1' }] }])
      ).toEqual([{ connectorId: 'portal-connector', fetchKey: 'room:5678' }])
    }
  })

  it('releases a room only completed Works still link, once per cache', () => {
    expect(findReleasedWorkRooms([A, A], [{ status: 'completed', linkedSources: [A] }])).toEqual([
      { connectorId: 'portal-connector', fetchKey: 'buddy:1234' }
    ])
  })

  it('names a cache by connector and fetchKey together', () => {
    const elsewhere = { ...A, connectorId: 'other-portal' }
    expect(
      findReleasedWorkRooms([A], [{ status: 'in-progress', linkedSources: [elsewhere] }])
    ).toEqual([{ connectorId: 'portal-connector', fetchKey: 'buddy:1234' }])
  })
})

describe('connectWorkRoomCacheRelease', () => {
  it('forgets the caches and removes the attachment folders the store releases, and unsubscribes both on dispose', () => {
    let listener: ((rooms: WorkRoomCacheKey[]) => void) | null = null
    let attachmentListener: ((release: WorkRoomAttachmentRelease) => void) | null = null
    const unsubscribe = vi.fn()
    const forget = vi.fn(async () => {})
    const release = vi.fn(async () => {})
    const dispose = connectWorkRoomCacheRelease(
      {
        onWorkRoomsReleased: (next) => {
          listener = next
          return unsubscribe
        },
        onWorkRoomAttachmentsReleased: (next) => {
          attachmentListener = next
          return unsubscribe
        }
      },
      { forget, attachments: { release } }
    )

    listener!([{ connectorId: 'portal-connector', fetchKey: 'buddy:1234' }])
    attachmentListener!({ groupId: 'w1', fetchKeys: 'all' })
    dispose()

    expect(forget).toHaveBeenCalledWith([
      { connectorId: 'portal-connector', fetchKey: 'buddy:1234' }
    ])
    expect(release).toHaveBeenCalledWith({ groupId: 'w1', fetchKeys: 'all' })
    expect(unsubscribe).toHaveBeenCalledTimes(2)
  })
})
