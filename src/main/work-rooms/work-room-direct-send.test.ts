import { describe, expect, it } from 'vitest'
import type { ProjectGroup } from '../../shared/types'
import type { WorkLinkedSource } from '../../shared/work-linked-sources'
import { setWorkRoomDirectSend, type WorkRoomDirectSendDeps } from './work-room-direct-send'
import { linkedRoom, workWithRooms } from './work-room-test-doubles'

const DIRECT = linkedRoom('direct-2291', 'buddy:1234')
const GROUP = linkedRoom('group-88123', 'room:5678')

function setup(groups: ProjectGroup[]) {
  const writes: WorkLinkedSource[][] = []
  const deps: WorkRoomDirectSendDeps = {
    store: { getProjectGroups: () => groups },
    ops: {
      setWorkLinkedSources: async (groupId, linkedSources) => {
        writes.push(linkedSources)
        const group = groups.find((entry) => entry.id === groupId)
        if (group) {
          group.linkedSources = linkedSources
        }
        return group ?? null
      }
    }
  }
  return { deps, writes, groups }
}

describe('setWorkRoomDirectSend (screen only)', () => {
  it('turns one room on and leaves every other room as the store holds it', async () => {
    const { deps, writes } = setup([workWithRooms('w1', [DIRECT, GROUP])])

    const result = await setWorkRoomDirectSend(deps, {
      groupId: 'w1',
      room: 'group-88123',
      allow: true
    })

    expect(result).toEqual({
      ok: true,
      groupId: 'w1',
      room: { ref: 'group-88123', label: 'room group-88123', kind: 'group' },
      allowDirectSend: true
    })
    expect(writes).toEqual([[DIRECT, { ...GROUP, allowDirectSend: true }]])
  })

  it('keeps a room linked after the screen loaded its list (by room-link, say)', async () => {
    const work = workWithRooms('w1', [DIRECT])
    const { deps, writes } = setup([work])
    // A form that loaded [DIRECT] would write [DIRECT] back; the toggle reads the store instead.
    work.linkedSources = [DIRECT, GROUP]

    await setWorkRoomDirectSend(deps, { groupId: 'w1', room: 'direct-2291', allow: true })

    expect(writes).toEqual([[{ ...DIRECT, allowDirectSend: true }, GROUP]])
  })

  it('writes nothing when the room already has that setting', async () => {
    const { deps, writes } = setup([workWithRooms('w1', [DIRECT])])

    expect(
      await setWorkRoomDirectSend(deps, { groupId: 'w1', room: 'direct-2291', allow: false })
    ).toMatchObject({ ok: true, allowDirectSend: false })
    expect(writes).toEqual([])
  })

  it('refuses a room the Work does not link, and a missing Work', async () => {
    const { deps, writes } = setup([workWithRooms('w1', [DIRECT])])

    expect(
      await setWorkRoomDirectSend(deps, { groupId: 'w1', room: 'group-88123', allow: true })
    ).toMatchObject({ ok: false, reason: 'room-not-linked' })
    expect(
      await setWorkRoomDirectSend(deps, { groupId: 'gone', room: 'direct-2291', allow: true })
    ).toMatchObject({ ok: false, reason: 'not-found' })
    expect(writes).toEqual([])
  })
})
