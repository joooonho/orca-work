import { describe, expect, it } from 'vitest'
import type { ProjectGroup } from '../../shared/types'
import type { WorkLinkedSource } from '../../shared/work-linked-sources'
import { setWorkRoomConfig, type WorkRoomConfigDeps } from './work-room-config'
import { linkedRoom, workWithRooms } from './work-room-test-doubles'

const DIRECT = linkedRoom('direct-2291', 'buddy:1234')
const GROUP = linkedRoom('group-88123', 'room:5678', {
  notify: 'all',
  notifyKeywords: ['배포']
})

function setup(groups: ProjectGroup[]) {
  const writes: WorkLinkedSource[][] = []
  const deps: WorkRoomConfigDeps = {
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
  return { deps, writes }
}

describe('setWorkRoomConfig', () => {
  it('turns direct sending on and keeps the notice settings and every other room', async () => {
    const { deps, writes } = setup([workWithRooms('w1', [DIRECT, GROUP])])

    const result = await setWorkRoomConfig(deps, {
      groupId: 'w1',
      room: 'group-88123',
      allowDirectSend: true
    })

    expect(result).toEqual({
      ok: true,
      group: { id: 'w1', name: 'Work w1', status: 'in-progress' },
      room: {
        ref: 'group-88123',
        label: 'room group-88123',
        kind: 'group',
        allowDirectSend: true,
        notify: 'all',
        notifyKeywords: ['배포']
      },
      previous: { allowDirectSend: false, notify: 'all', notifyKeywords: ['배포'] },
      changed: true
    })
    expect(writes).toEqual([[DIRECT, { ...GROUP, allowDirectSend: true }]])
  })

  it('changes only the notice mode, reading the default for a room that never set one', async () => {
    const { deps, writes } = setup([workWithRooms('w1', [DIRECT])])

    const result = await setWorkRoomConfig(deps, {
      groupId: 'w1',
      room: 'direct-2291',
      notify: 'off'
    })

    expect(result).toMatchObject({
      ok: true,
      previous: { allowDirectSend: false, notify: 'mentions', notifyKeywords: [] },
      room: { allowDirectSend: false, notify: 'off', notifyKeywords: [] },
      changed: true
    })
    expect(writes).toEqual([[{ ...DIRECT, notify: 'off' }]])
  })

  it('normalizes the keywords, and an empty list clears them', async () => {
    const { deps, writes } = setup([workWithRooms('w1', [GROUP])])

    expect(
      await setWorkRoomConfig(deps, {
        groupId: 'w1',
        room: 'group-88123',
        notifyKeywords: [' 장애 ', '', '배포', '장애']
      })
    ).toMatchObject({ ok: true, room: { notifyKeywords: ['장애', '배포'] }, changed: true })

    const cleared = await setWorkRoomConfig(deps, {
      groupId: 'w1',
      room: 'group-88123',
      notifyKeywords: []
    })
    expect(cleared).toMatchObject({
      ok: true,
      previous: { notifyKeywords: ['장애', '배포'] },
      room: { notify: 'all', notifyKeywords: [] },
      changed: true
    })
    expect(writes).toHaveLength(2)
    expect(writes[1][0]).not.toHaveProperty('notifyKeywords')
    expect(writes[1][0].notify).toBe('all')
  })

  it('writes nothing and answers changed: false when every value is already stored', async () => {
    const { deps, writes } = setup([workWithRooms('w1', [GROUP])])

    const result = await setWorkRoomConfig(deps, {
      groupId: 'w1',
      room: 'group-88123',
      allowDirectSend: false,
      notify: 'all',
      notifyKeywords: ['배포 ']
    })

    expect(result).toMatchObject({
      ok: true,
      changed: false,
      previous: { allowDirectSend: false, notify: 'all', notifyKeywords: ['배포'] },
      room: { allowDirectSend: false, notify: 'all', notifyKeywords: ['배포'] }
    })
    expect(writes).toEqual([])
  })

  it('treats setting the default mode on a room without one as no change', async () => {
    const { deps, writes } = setup([workWithRooms('w1', [DIRECT])])

    expect(
      await setWorkRoomConfig(deps, { groupId: 'w1', room: 'direct-2291', notify: 'mentions' })
    ).toMatchObject({ ok: true, changed: false })
    expect(writes).toEqual([])
  })

  it('refuses a room the Work does not link, and a missing Work, writing nothing', async () => {
    const { deps, writes } = setup([workWithRooms('w1', [DIRECT])])

    expect(
      await setWorkRoomConfig(deps, { groupId: 'w1', room: 'group-88123', allowDirectSend: true })
    ).toMatchObject({
      ok: false,
      reason: 'room-not-linked',
      message: 'Room group-88123 is not linked to Work "Work w1". Linked rooms: direct-2291.'
    })
    expect(
      await setWorkRoomConfig(deps, { groupId: 'gone', room: 'direct-2291', notify: 'all' })
    ).toMatchObject({ ok: false, reason: 'not-found' })
    expect(writes).toEqual([])
  })

  it('keeps a room linked after the request was made (by room-link, say)', async () => {
    const work = workWithRooms('w1', [DIRECT])
    const { deps, writes } = setup([work])
    work.linkedSources = [DIRECT, GROUP]

    await setWorkRoomConfig(deps, { groupId: 'w1', room: 'direct-2291', notify: 'all' })

    expect(writes).toEqual([[{ ...DIRECT, notify: 'all' }, GROUP]])
  })
})
