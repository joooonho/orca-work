import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FolderWorkspacePathStatus } from '../../../../shared/folder-workspace-path-status'
import type { ProjectGroup } from '../../../../shared/types'
import {
  createCompatibleRuntimeStatusResponseIfNeeded,
  type RuntimeEnvironmentCallRequest
} from '../../runtime/runtime-compatibility-test-fixture'
import { clearRuntimeCompatibilityCacheForTests } from '../../runtime/runtime-rpc-client'
import { createTestStore } from './store-test-helpers'

const GROUP_COUNT = 40
const getPathStatus = vi.fn()
const runtimeCall = vi.fn()

const groups: ProjectGroup[] = Array.from({ length: GROUP_COUNT }, (_, index) => ({
  id: `group-${index}`,
  name: `Group ${index}`,
  parentPath: `/workspace/${index}`,
  parentGroupId: null,
  createdFrom: 'folder-scan',
  tabOrder: index,
  isCollapsed: false,
  color: null,
  createdAt: 1,
  updatedAt: 1
}))

const requestFor = (index: number) => ({
  scope: 'project-group' as const,
  projectGroupId: `group-${index}`
})

function setup() {
  const store = createTestStore()
  store.setState({ projectGroups: groups })
  const cacheWrites = vi.fn()
  store.subscribe((state, previous) => {
    if (state.folderWorkspacePathStatuses !== previous.folderWorkspacePathStatuses) {
      cacheWrites()
    }
  })
  const fetchStatus = (index: number): Promise<FolderWorkspacePathStatus | null> =>
    store.getState().fetchFolderWorkspacePathStatus(requestFor(index), { force: true })
  const entryFor = (index: number) =>
    store.getState().folderWorkspacePathStatuses[
      store.getState().getFolderWorkspacePathStatusCacheKey(requestFor(index))
    ]
  return { store, cacheWrites, fetchStatus, entryFor }
}

/** Each response arrives in its own task, as separate IPC replies do. */
function respondAfter(delayMs: (index: number) => number): void {
  getPathStatus.mockImplementation(
    ({ projectGroupId }: { projectGroupId: string }) =>
      new Promise((resolve) => {
        const index = Number(projectGroupId.slice('group-'.length))
        setTimeout(() => resolve({ path: `/workspace/${index}`, exists: true }), delayMs(index))
      })
  )
}

beforeEach(() => {
  vi.useFakeTimers()
  clearRuntimeCompatibilityCacheForTests()
  getPathStatus.mockReset()
  runtimeCall.mockReset()
  vi.stubGlobal('window', {
    api: {
      folderWorkspaces: { getPathStatus },
      runtimeEnvironments: {
        call: (args: RuntimeEnvironmentCallRequest) =>
          createCompatibleRuntimeStatusResponseIfNeeded(args) ?? runtimeCall(args)
      }
    }
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('folder workspace path status write batching', () => {
  it('writes the store far fewer times than there are responses', async () => {
    respondAfter((index) => index + 1)
    const { cacheWrites, fetchStatus, entryFor } = setup()

    const all = Promise.all(groups.map((_, index) => fetchStatus(index)))
    await vi.advanceTimersByTimeAsync(500)
    await all

    expect(groups.every((_, index) => entryFor(index)?.status.exists)).toBe(true)
    expect(cacheWrites.mock.calls.length).toBeLessThanOrEqual(2)
  })

  it('applies local results while a slow remote is still pending', async () => {
    respondAfter((index) => index + 1)
    runtimeCall.mockImplementation(() => new Promise(() => {}))
    const { store, fetchStatus, entryFor } = setup()

    void store.getState().fetchFolderWorkspacePathStatus(requestFor(39), {
      force: true,
      runtimeEnvironmentId: 'env-slow'
    })
    const locals = [0, 1, 2].map(fetchStatus)
    await vi.advanceTimersByTimeAsync(200)
    await Promise.all(locals)

    expect(runtimeCall).toHaveBeenCalled()
    expect([0, 1, 2].every((index) => entryFor(index)?.status.exists)).toBe(true)
  })

  it('stamps checkedAt with the response time, not the batched write time', async () => {
    respondAfter((index) => (index === 0 ? 1 : 10))
    const { fetchStatus, entryFor } = setup()
    const startedAt = Date.now()

    const both = Promise.all([fetchStatus(0), fetchStatus(1)])
    await vi.advanceTimersByTimeAsync(200)
    await both

    expect(entryFor(1)?.checkedAt).toBe(startedAt + 10)
  })

  it('renews checkedAt but keeps the status reference when the status is unchanged', async () => {
    respondAfter(() => 1)
    const { fetchStatus, entryFor } = setup()
    const first = fetchStatus(0)
    await vi.advanceTimersByTimeAsync(200)
    await first
    const before = entryFor(0)

    const second = fetchStatus(0)
    await vi.advanceTimersByTimeAsync(200)
    await second

    expect(entryFor(0)?.checkedAt).toBeGreaterThan(before!.checkedAt)
    expect(entryFor(0)?.status).toBe(before!.status)
  })

  it('drops a batched response whose request went stale before the write', async () => {
    respondAfter((index) => (index === 0 ? 1 : 10))
    const { store, fetchStatus, entryFor } = setup()

    const both = Promise.all([fetchStatus(0), fetchStatus(1)])
    await vi.advanceTimersByTimeAsync(20)
    store.setState({
      projectGroups: groups.map((group, index) =>
        index === 1 ? { ...group, parentPath: '/workspace/moved' } : group
      )
    })
    await vi.advanceTimersByTimeAsync(200)
    await both

    expect(entryFor(0)?.status.exists).toBe(true)
    expect(entryFor(1)).toBeUndefined()
  })

  it('does not restore a batched response after the cache was reset', async () => {
    respondAfter((index) => (index === 0 ? 1 : 10))
    const { store, fetchStatus, entryFor } = setup()

    const both = Promise.all([fetchStatus(0), fetchStatus(1)])
    await vi.advanceTimersByTimeAsync(20)
    store.setState({ folderWorkspacePathStatuses: {} })
    await vi.advanceTimersByTimeAsync(200)
    await both

    expect(entryFor(1)).toBeUndefined()
  })
})
