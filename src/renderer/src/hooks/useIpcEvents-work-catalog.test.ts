import type * as ReactModule from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FolderWorkspace, ProjectGroup } from '../../../shared/types'
import { createCompatibleRuntimeStatusResponse } from '../runtime/runtime-compatibility-test-fixture'

const cleanups = vi.hoisted(() => [] as (() => void)[])

vi.mock('react', async () => {
  const actual = await vi.importActual<typeof ReactModule>('react')
  return {
    ...actual,
    useEffect: (effect: () => void | (() => void)) => {
      const cleanup = effect()
      if (cleanup) {
        cleanups.push(cleanup)
      }
    }
  }
})

type Catalog = { groups: ProjectGroup[]; folderWorkspaces: FolderWorkspace[] }

const work = (id: string): ProjectGroup => ({ id, name: id, tabOrder: 0 }) as ProjectGroup
const folder = (id: string, projectGroupId: string): FolderWorkspace =>
  ({ id, projectGroupId, name: id }) as FolderWorkspace

let local: Catalog
let remotes: Record<string, Catalog>
let unresponsive: Set<string>
let fireLocalReposChanged: () => void
let runtimeEvents: Map<string, (response: unknown) => void>

const never = (): Promise<never> => new Promise(() => {})

/** Unlisted preload members: `on*` hand back an unsubscribe, everything else stays pending. */
function preloadNamespace(members: Record<string, unknown> = {}): unknown {
  return new Proxy(members, {
    get: (target, key: string) => {
      if (key in target) {
        return target[key]
      }
      return key.startsWith('on') ? () => () => {} : never
    }
  })
}

beforeEach(() => {
  vi.resetModules()
  local = { groups: [work('local-work')], folderWorkspaces: [folder('local-docs', 'local-work')] }
  remotes = {
    'env-1': { groups: [work('work-1')], folderWorkspaces: [folder('docs-1', 'work-1')] },
    'env-2': { groups: [work('work-2')], folderWorkspaces: [folder('docs-2', 'work-2')] }
  }
  unresponsive = new Set()
  runtimeEvents = new Map()

  const call = async (args: { selector: string; method: string }): Promise<unknown> => {
    if (unresponsive.has(args.selector)) {
      return never()
    }
    if (args.method === 'status.get') {
      return createCompatibleRuntimeStatusResponse()
    }
    const catalog = remotes[args.selector]
    return {
      id: args.method,
      ok: true,
      result: {
        repos: [],
        projects: [],
        setups: [],
        lineage: {},
        groups: catalog.groups,
        folderWorkspaces: catalog.folderWorkspaces,
        items: []
      },
      _meta: { runtimeId: args.selector }
    }
  }
  const namespaces: Record<string, unknown> = {
    repos: preloadNamespace({
      list: async () => [],
      onChanged: (listener: () => void) => {
        fireLocalReposChanged = listener
        return () => {}
      }
    }),
    worktrees: preloadNamespace({ listLineage: async () => ({}) }),
    projects: preloadNamespace({ list: async () => [], listHostSetups: async () => [] }),
    projectGroups: preloadNamespace({ list: async () => local.groups }),
    folderWorkspaces: preloadNamespace({ list: async () => local.folderWorkspaces }),
    scheduleItems: preloadNamespace({ list: async () => [] }),
    runtimeEnvironments: preloadNamespace({
      call,
      list: async () => Object.keys(remotes).map((id) => ({ id })),
      subscribe: async (
        args: { selector: string },
        callbacks: { onResponse: (response: unknown) => void }
      ) => {
        runtimeEvents.set(args.selector, callbacks.onResponse)
        return { unsubscribe: () => {}, sendBinary: () => {} }
      }
    })
  }
  vi.stubGlobal('window', {
    api: new Proxy(namespaces, {
      get: (target, key: string) => (target[key] ??= preloadNamespace())
    }),
    location: { search: '', hash: '', href: 'http://localhost/' },
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
    setTimeout,
    clearTimeout
  })
})

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
  vi.unstubAllGlobals()
})

async function mountWithHosts(activeRuntimeEnvironmentId: string | null) {
  const { useAppStore } = await import('../store')
  const { useIpcEvents: mountIpcBridge } = await import('./useIpcEvents')
  useAppStore.setState({
    settings: { activeRuntimeEnvironmentId } as never,
    runtimeEnvironments: Object.keys(remotes).map((id) => ({ id })) as never
  })
  await useAppStore.getState().fetchProjectGroupsForAllHosts()
  await useAppStore.getState().fetchFolderWorkspacesForAllHosts()
  mountIpcBridge()
  return useAppStore
}

type Store = Awaited<ReturnType<typeof mountWithHosts>>

function catalogIds(store: Store): { groups: string[]; folders: string[] } {
  const { projectGroups, folderWorkspaces } = store.getState()
  return {
    groups: projectGroups.map((group) => group.id).sort(),
    folders: folderWorkspaces.map((workspace) => workspace.id).sort()
  }
}

function markReachable(store: Store, environmentId: string): void {
  const response = createCompatibleRuntimeStatusResponse()
  store.getState().setRuntimeEnvironmentStatus(environmentId, {
    status: response.ok ? response.result : null,
    checkedAt: Date.now()
  })
}

describe('Work catalog IPC refreshes', () => {
  it('applies a local change immediately and keeps remote Works while a server hangs', async () => {
    const store = await mountWithHosts(null)
    unresponsive.add('env-1')
    local = { groups: [work('local-new')], folderWorkspaces: [folder('new-docs', 'local-new')] }

    fireLocalReposChanged()

    await vi.waitFor(() =>
      expect(catalogIds(store)).toEqual({
        groups: ['local-new', 'work-1', 'work-2'],
        folders: ['docs-1', 'docs-2', 'new-docs']
      })
    )
  })

  it('applies a local change immediately even when the active server hangs', async () => {
    const store = await mountWithHosts('env-1')
    unresponsive.add('env-1')
    local = { groups: [work('local-new')], folderWorkspaces: [folder('new-docs', 'local-new')] }

    fireLocalReposChanged()

    await vi.waitFor(() =>
      expect(catalogIds(store)).toEqual({
        groups: ['local-new', 'work-1', 'work-2'],
        folders: ['docs-1', 'docs-2', 'new-docs']
      })
    )
  })

  it('loads the Works of a server that becomes reachable, and again after a reconnect', async () => {
    const store = await mountWithHosts(null)
    store.setState({ projectGroups: [], folderWorkspaces: [] })

    markReachable(store, 'env-1')
    await vi.waitFor(() =>
      expect(catalogIds(store)).toEqual({ groups: ['work-1'], folders: ['docs-1'] })
    )

    store.getState().setRuntimeEnvironmentStatus('env-1', { status: null, checkedAt: Date.now() })
    remotes['env-1'] = {
      groups: [work('work-1b')],
      folderWorkspaces: [folder('docs-1b', 'work-1b')]
    }
    markReachable(store, 'env-1')
    await vi.waitFor(
      () => expect(catalogIds(store)).toEqual({ groups: ['work-1b'], folders: ['docs-1b'] }),
      { timeout: 10_000 }
    )
  })

  it("applies a server's reposChanged to that server's Works only", async () => {
    const store = await mountWithHosts(null)
    markReachable(store, 'env-1')
    await vi.waitFor(() => expect(runtimeEvents.has('env-1')).toBe(true))
    remotes['env-1'] = {
      groups: [work('work-1b')],
      folderWorkspaces: [folder('docs-1b', 'work-1b')]
    }
    // An unfetched change elsewhere proves only env-1 is re-read.
    remotes['env-2'] = { groups: [], folderWorkspaces: [] }

    runtimeEvents.get('env-1')!({ ok: true, result: { type: 'reposChanged' } })

    await vi.waitFor(
      () =>
        expect(catalogIds(store)).toEqual({
          groups: ['local-work', 'work-1b', 'work-2'],
          folders: ['docs-1b', 'docs-2', 'local-docs']
        }),
      { timeout: 10_000 }
    )
  })
})
