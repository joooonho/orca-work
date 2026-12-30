import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestStore } from './store-test-helpers'
import type { ProjectGroup, ScheduleItem } from '../../../../shared/types'
import type { IntakeProvenance } from '../../../../shared/intake-types'

const PROVENANCE: IntakeProvenance = {
  kind: 'created-by-intake',
  connectorId: 'portal-connector',
  roundId: 'round-1',
  candidateId: 'messenger:direct-2291:88213',
  createdAt: 1,
  origins: [],
  writtenFiles: [],
  seenAt: 5
}

const WORK: ProjectGroup = {
  id: 'work-1',
  name: '샘플 결제 포털 SSL 인증서 교체',
  parentPath: null,
  parentGroupId: null,
  createdFrom: 'intake',
  status: 'pending',
  tabOrder: 0,
  isCollapsed: false,
  color: null,
  createdAt: 1,
  updatedAt: 1
}

const ITEM: ScheduleItem = {
  id: 'item-1',
  title: '인증서 만료',
  date: '2026-10-02',
  projectGroupId: 'work-1',
  done: false,
  createdAt: 1,
  updatedAt: 1
}

const projectGroupsUpdate = vi.fn()
const scheduleItemsUpdate = vi.fn()

beforeEach(() => {
  projectGroupsUpdate.mockReset()
  scheduleItemsUpdate.mockReset()
  vi.stubGlobal('window', {
    api: {
      projectGroups: { update: projectGroupsUpdate },
      scheduleItems: { update: scheduleItemsUpdate }
    }
  })
})

// Why: the [new] marker is the one provenance field the UI writes; the store must carry it both ways.
describe('intake provenance through the renderer store', () => {
  it('sends a Work seenAt update and keeps the returned provenance', async () => {
    projectGroupsUpdate.mockResolvedValue({ ...WORK, intakeProvenance: PROVENANCE })
    const store = createTestStore()
    store.setState({ projectGroups: [WORK] })

    await expect(store.getState().updateProjectGroup('work-1', { intakeSeenAt: 5 })).resolves.toBe(
      true
    )

    expect(projectGroupsUpdate).toHaveBeenCalledWith({
      groupId: 'work-1',
      updates: { intakeSeenAt: 5 }
    })
    expect(store.getState().projectGroups[0]).toMatchObject({
      createdFrom: 'intake',
      status: 'pending',
      intakeProvenance: PROVENANCE
    })
  })

  it('sends a schedule item seenAt update and keeps the returned provenance', async () => {
    scheduleItemsUpdate.mockResolvedValue({ ...ITEM, intakeProvenance: PROVENANCE })
    const store = createTestStore()
    store.setState({ scheduleItems: [ITEM] })

    await expect(store.getState().updateScheduleItem('item-1', { intakeSeenAt: 5 })).resolves.toBe(
      true
    )

    expect(scheduleItemsUpdate).toHaveBeenCalledWith({
      scheduleItemId: 'item-1',
      updates: { intakeSeenAt: 5 }
    })
    expect(store.getState().scheduleItems[0].intakeProvenance).toEqual(PROVENANCE)
  })
})
