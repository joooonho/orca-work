import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestStore } from './store-test-helpers'
import type { FolderWorkspace, ProjectGroup } from '../../../../shared/types'
import type { PublicKnownRuntimeEnvironment } from '../../../../shared/runtime-environments'
import {
  createCompatibleRuntimeStatusResponseIfNeeded,
  type RuntimeEnvironmentCallRequest
} from '../../runtime/runtime-compatibility-test-fixture'
import { clearRuntimeCompatibilityCacheForTests } from '../../runtime/runtime-rpc-client'

type HostCatalog = { groups: ProjectGroup[]; folderWorkspaces: FolderWorkspace[] }

function work(id: string, extra: Partial<ProjectGroup> = {}): ProjectGroup {
  return {
    id,
    name: id,
    parentPath: `/${id}`,
    parentGroupId: null,
    createdFrom: 'manual',
    tabOrder: 0,
    isCollapsed: false,
    color: null,
    createdAt: 1,
    updatedAt: 1,
    ...extra
  }
}

function folder(id: string, projectGroupId: string): FolderWorkspace {
  return {
    id,
    projectGroupId,
    name: id,
    folderPath: `/${id}`,
    linkedTask: null,
    comment: '',
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 1,
    createdAt: 1,
    updatedAt: 1
  }
}

let local: HostCatalog
let remotes: Record<string, HostCatalog>
const runtimeCall = vi.fn()

beforeEach(() => {
  clearRuntimeCompatibilityCacheForTests()
  local = { groups: [work('local-work')], folderWorkspaces: [folder('local-docs', 'local-work')] }
  remotes = {
    'env-1': { groups: [work('work-1')], folderWorkspaces: [folder('docs-1', 'work-1')] },
    'env-2': { groups: [work('work-2')], folderWorkspaces: [folder('docs-2', 'work-2')] }
  }
  runtimeCall.mockReset()
  runtimeCall.mockImplementation(
    async (args: RuntimeEnvironmentCallRequest & { selector: string }) => {
      const status = createCompatibleRuntimeStatusResponseIfNeeded(args)
      if (status) {
        return status
      }
      const catalog = remotes[args.selector]
      return {
        id: args.method,
        ok: true,
        result:
          args.method === 'projectGroup.list'
            ? { groups: catalog.groups }
            : { folderWorkspaces: catalog.folderWorkspaces },
        _meta: { runtimeId: args.selector }
      }
    }
  )
  vi.stubGlobal('window', {
    api: {
      projectGroups: { list: async () => local.groups },
      folderWorkspaces: { list: async () => local.folderWorkspaces },
      runtimeEnvironments: {
        call: runtimeCall,
        list: async () => Object.keys(remotes).map((id) => ({ id }))
      }
    },
    dispatchEvent: vi.fn()
  })
})

async function loadedStore(): Promise<ReturnType<typeof createTestStore>> {
  const store = createTestStore()
  store.setState({
    settings: { activeRuntimeEnvironmentId: null } as never,
    runtimeEnvironments: Object.keys(remotes).map(
      (id) => ({ id }) as unknown as PublicKnownRuntimeEnvironment
    )
  })
  await store.getState().fetchProjectGroupsForAllHosts()
  await store.getState().fetchFolderWorkspacesForAllHosts()
  return store
}

function catalogIds(store: ReturnType<typeof createTestStore>): {
  groups: string[]
  folders: string[]
} {
  return {
    groups: store
      .getState()
      .projectGroups.map((group) => group.id)
      .sort(),
    folders: store
      .getState()
      .folderWorkspaces.map((workspace) => workspace.id)
      .sort()
  }
}

describe('Work catalog refreshes stay scoped to the fetched host', () => {
  it('keeps remote Works and document folders when the local catalog is refetched', async () => {
    const store = await loadedStore()

    await store.getState().fetchProjectGroups()
    await store.getState().fetchFolderWorkspaces()

    expect(catalogIds(store)).toEqual({
      groups: ['local-work', 'work-1', 'work-2'],
      folders: ['docs-1', 'docs-2', 'local-docs']
    })
  })

  it('drops a locally deleted Work and its document folder without touching remote ones', async () => {
    const store = await loadedStore()
    local = { groups: [], folderWorkspaces: [] }

    await store.getState().fetchProjectGroups()
    await store.getState().fetchFolderWorkspaces()

    expect(catalogIds(store)).toEqual({
      groups: ['work-1', 'work-2'],
      folders: ['docs-1', 'docs-2']
    })
  })

  it('drops a deleted SSH-backed Work, which the local catalog also owns', async () => {
    local.groups.push(work('ssh-work', { connectionId: 'ssh-1' }))
    local.folderWorkspaces.push(folder('ssh-docs', 'ssh-work'))
    const store = await loadedStore()
    expect(catalogIds(store).folders).toContain('ssh-docs')
    local = { groups: [work('local-work')], folderWorkspaces: [folder('local-docs', 'local-work')] }

    await store.getState().fetchProjectGroups()
    await store.getState().fetchFolderWorkspaces()

    expect(catalogIds(store)).toEqual({
      groups: ['local-work', 'work-1', 'work-2'],
      folders: ['docs-1', 'docs-2', 'local-docs']
    })
  })

  it('drops a deleted document folder of a surviving SSH-backed Work', async () => {
    local.groups.push(work('ssh-work', { connectionId: 'ssh-1' }))
    local.folderWorkspaces.push(folder('ssh-docs', 'ssh-work'))
    const store = await loadedStore()
    local.folderWorkspaces = [folder('local-docs', 'local-work')]

    await store.getState().fetchProjectGroups()
    await store.getState().fetchFolderWorkspaces()

    expect(catalogIds(store).folders).toEqual(['docs-1', 'docs-2', 'local-docs'])
  })

  it('refreshes only the active runtime when a server is active', async () => {
    const store = await loadedStore()
    store.setState({ settings: { activeRuntimeEnvironmentId: 'env-1' } as never })
    remotes['env-1'] = {
      groups: [work('work-1b')],
      folderWorkspaces: [folder('docs-1b', 'work-1b')]
    }

    await store.getState().fetchProjectGroups()
    await store.getState().fetchFolderWorkspaces()

    expect(catalogIds(store)).toEqual({
      groups: ['local-work', 'work-1b', 'work-2'],
      folders: ['docs-1b', 'docs-2', 'local-docs']
    })
  })

  it('does not resurrect Works of a server removed while its catalog was loading', async () => {
    const store = await loadedStore()
    const respond = runtimeCall.getMockImplementation()!
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    runtimeCall.mockImplementation(async (args) => {
      await gate
      return respond(args)
    })
    const groups = store.getState().fetchProjectGroupsForAllHosts()
    const folders = store.getState().fetchFolderWorkspacesForAllHosts()
    const workCatalog = store.getState().fetchRuntimeEnvironmentWorkCatalog?.('env-1')

    store
      .getState()
      .setRuntimeEnvironments([{ id: 'env-2' } as unknown as PublicKnownRuntimeEnvironment])
    release()
    await Promise.all([groups, folders, workCatalog])

    expect(catalogIds(store)).toEqual({
      groups: ['local-work', 'work-2'],
      folders: ['docs-2', 'local-docs']
    })
  })

  it('retires the Works of a removed server, since local refreshes no longer wipe them', async () => {
    const store = await loadedStore()

    store
      .getState()
      .setRuntimeEnvironments([{ id: 'env-2' } as unknown as PublicKnownRuntimeEnvironment])

    expect(catalogIds(store)).toEqual({
      groups: ['local-work', 'work-2'],
      folders: ['docs-2', 'local-docs']
    })
  })
})
