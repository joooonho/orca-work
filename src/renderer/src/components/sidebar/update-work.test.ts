import { describe, expect, it, vi } from 'vitest'
import type { FolderWorkspace, ProjectGroup, Repo, Worktree } from '../../../../shared/types'
import { updateWork, type UpdateWorkDependencies } from './update-work'
import { draftFromWork } from './work-edit-draft'

const GROUP = {
  id: 'group-1',
  name: 'Acme',
  parentPath: null,
  createdFrom: 'manual',
  referenceFolderPaths: [],
  createdAt: 0,
  updatedAt: 0
} as unknown as ProjectGroup

const FOLDER = {
  id: 'fw-1',
  projectGroupId: GROUP.id,
  name: 'acme',
  folderPath: '/docs/acme',
  connectionId: null,
  linkedTask: null,
  createdAt: 0
} as FolderWorkspace

const REPOS = [{ id: 'r1' }, { id: 'r2' }] as Repo[]

// Why: r2's base is its main checkout (`main`); r1's members are on `master-…`, which must not leak into r2's name.
const WORKTREES = [
  {
    id: 'r1::/a',
    repoId: 'r1',
    branch: 'master-acme',
    projectGroupId: GROUP.id
  },
  {
    id: 'r1::/b',
    repoId: 'r1',
    branch: 'master-acme-b',
    projectGroupId: GROUP.id
  },
  {
    id: 'r2::/main',
    repoId: 'r2',
    branch: 'main',
    isMainWorktree: true,
    projectGroupId: null
  }
] as Worktree[]

const SOURCE = {
  group: GROUP,
  folderWorkspace: FOLDER,
  repos: REPOS,
  worktrees: WORKTREES
}

function dependencies(overrides: Partial<UpdateWorkDependencies> = {}): UpdateWorkDependencies {
  return {
    createFolderWorkspace: vi.fn(async () => ({
      ...FOLDER,
      id: 'fw-new',
      folderPath: '/docs/new'
    })),
    updateFolderWorkspace: vi.fn(async () => true),
    repos: REPOS,
    worktrees: WORKTREES,
    defaultBranchByRepoId: new Map(),
    createWorktree: vi.fn(
      async (projectId: string, branch: string) =>
        ({
          id: `${projectId}::/wt/${branch}`,
          repoId: projectId,
          branch
        }) as Worktree
    ),
    bindWorktreeToWork: vi.fn(async () => {}),
    updateProjectGroup: vi.fn(async () => true),
    writePmGuide: vi.fn(async () => 'written' as const),
    ...overrides
  }
}

describe('updateWork', () => {
  it('does nothing when the draft matches the Work', async () => {
    const source = SOURCE
    const deps = dependencies()
    const outcome = await updateWork(source, draftFromWork(source), deps)
    expect(outcome.changed).toBe(false)
    expect(deps.updateProjectGroup).not.toHaveBeenCalled()
    expect(deps.updateFolderWorkspace).not.toHaveBeenCalled()
    expect(deps.createWorktree).not.toHaveBeenCalled()
    expect(deps.bindWorktreeToWork).not.toHaveBeenCalled()
  })

  it('sends only changed schedule dates, blank to clear', async () => {
    const source = {
      ...SOURCE,
      group: { ...SOURCE.group, startDate: '2026-09-01', dueDate: '2026-09-30' }
    }
    const deps = dependencies()
    const draft = { ...draftFromWork(source), dueDate: '' }
    const outcome = await updateWork(source, draft, deps)

    expect(outcome.changed).toBe(true)
    expect(deps.updateProjectGroup).toHaveBeenCalledWith('group-1', { dueDate: '' })
  })

  it('saves a changed color and clears it with null when emptied', async () => {
    const source = { ...SOURCE, group: { ...SOURCE.group, color: '#ef4444' } }
    let deps = dependencies()
    await updateWork(source, { ...draftFromWork(source), color: '#22c55e' }, deps)
    expect(deps.updateProjectGroup).toHaveBeenCalledWith('group-1', { color: '#22c55e' })

    deps = dependencies()
    await updateWork(source, { ...draftFromWork(source), color: '' }, deps)
    expect(deps.updateProjectGroup).toHaveBeenCalledWith('group-1', { color: null })
  })

  it('saves a chosen icon, clears it with null, and ignores an equal copy', async () => {
    const rocket = { type: 'lucide' as const, name: 'Rocket' }
    const source = { ...SOURCE, group: { ...SOURCE.group, icon: rocket } }
    let deps = dependencies()
    await updateWork(
      source,
      { ...draftFromWork(source), icon: { type: 'emoji', emoji: '🚀' } },
      deps
    )
    expect(deps.updateProjectGroup).toHaveBeenCalledWith('group-1', {
      icon: { type: 'emoji', emoji: '🚀' }
    })

    deps = dependencies()
    await updateWork(source, { ...draftFromWork(source), icon: null }, deps)
    expect(deps.updateProjectGroup).toHaveBeenCalledWith('group-1', { icon: null })

    deps = dependencies()
    const outcome = await updateWork(
      source,
      { ...draftFromWork(source), icon: { ...rocket } },
      deps
    )
    expect(outcome.changed).toBe(false)
    expect(deps.updateProjectGroup).not.toHaveBeenCalled()
  })

  it('saves the group, moves the folder, and re-binds member worktrees — only what changed', async () => {
    const source = SOURCE
    const deps = dependencies()
    const draft = {
      ...draftFromWork(source),
      name: 'Acme v2',
      folderPath: '/docs/acme-v2',
      selectedProjectIds: new Set(['r2']),
      referenceFolderPaths: ['/docs/ref']
    }
    const outcome = await updateWork(source, draft, deps)

    expect(outcome).toMatchObject({
      changed: true,
      groupSaved: true,
      folderSaved: true
    })
    expect(deps.updateProjectGroup).toHaveBeenCalledWith('group-1', {
      name: 'Acme v2',
      referenceFolderPaths: ['/docs/ref']
    })
    expect(deps.updateFolderWorkspace).toHaveBeenCalledWith('fw-1', {
      folderPath: '/docs/acme-v2',
      name: 'acme-v2'
    })
    // Why: r2 is added on its own base with the *new* name; r1 is removed by detaching *all* its members, none deleted.
    expect(deps.createWorktree).toHaveBeenCalledWith('r2', 'main-2', 'main')
    expect(deps.bindWorktreeToWork).toHaveBeenCalledWith('r2::/wt/main-2', 'group-1')
    expect(deps.bindWorktreeToWork).toHaveBeenCalledWith('r1::/a', null)
    expect(deps.bindWorktreeToWork).toHaveBeenCalledWith('r1::/b', null)
    expect(deps.createFolderWorkspace).not.toHaveBeenCalled()
    expect(deps.writePmGuide).not.toHaveBeenCalled()
  })

  it('attaches a document folder to a Work that had none', async () => {
    const source = { ...SOURCE, folderWorkspace: null }
    const deps = dependencies()
    const draft = {
      ...draftFromWork(source),
      folderPath: '/docs/new',
      createPmGuide: true
    }
    const outcome = await updateWork(source, draft, deps)

    expect(deps.createFolderWorkspace).toHaveBeenCalledWith({
      projectGroupId: 'group-1',
      name: 'new',
      folderPath: '/docs/new'
    })
    // Why: the guide goes into the folder that was just created, not the (absent) old one.
    expect(deps.writePmGuide).toHaveBeenCalledWith(
      expect.objectContaining({ folderPath: '/docs/new' })
    )
    expect(outcome.pmGuide).toBe('written')
  })

  it('reports a project whose worktree could not be created instead of throwing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const source = SOURCE
    const deps = dependencies({
      defaultBranchByRepoId: new Map(),
      createWorktree: vi.fn(async () => {
        throw new Error('git failed')
      })
    })
    const draft = {
      ...draftFromWork(source),
      selectedProjectIds: new Set(['r1', 'r2'])
    }
    const outcome = await updateWork(source, draft, deps)
    expect(outcome.failedProjects).toEqual([{ projectId: 'r2', reason: 'worktree_create_failed' }])
    expect(outcome.failedProjectIds).toEqual(['r2'])
  })
})

describe('updateWork with linked sources', () => {
  const ROOM = {
    connectorId: 'portal-connector',
    source: 'messenger',
    kind: 'direct',
    ref: 'direct-2291',
    label: '김민수',
    fetchKey: 'buddy:1234',
    allowDirectSend: false,
    linkedAt: 1
  } as const
  const LINKED = { ...SOURCE, group: { ...GROUP, linkedSources: [ROOM] } }

  // Why: a save that rewrote the list from a stale draft would drop rooms linked elsewhere since.
  it('never sends linked sources when the name, schedule, or folder changes', async () => {
    const deps = dependencies()
    await updateWork(
      LINKED,
      {
        ...draftFromWork(LINKED),
        name: 'Acme v2',
        startDate: '2026-10-01',
        folderPath: '/docs/acme-v2'
      },
      deps
    )
    expect(deps.updateProjectGroup).toHaveBeenCalledWith('group-1', {
      name: 'Acme v2',
      startDate: '2026-10-01'
    })
    expect(deps.updateFolderWorkspace).toHaveBeenCalledWith('fw-1', {
      folderPath: '/docs/acme-v2',
      name: 'acme-v2'
    })
  })

  it('sends the whole list when the rooms change, and an empty list to unlink all', async () => {
    const deps = dependencies()
    const added = { ...ROOM, kind: 'group' as const, ref: 'group-1', fetchKey: 'room:1' }
    await updateWork(LINKED, { ...draftFromWork(LINKED), linkedSources: [ROOM, added] }, deps)
    await updateWork(LINKED, { ...draftFromWork(LINKED), linkedSources: [] }, deps)
    expect(deps.updateProjectGroup).toHaveBeenNthCalledWith(1, 'group-1', {
      linkedSources: [ROOM, added]
    })
    expect(deps.updateProjectGroup).toHaveBeenNthCalledWith(2, 'group-1', { linkedSources: [] })
  })

  it('prefetches only the rooms this save newly links, and only once it is saved', async () => {
    const added = { ...ROOM, kind: 'group' as const, ref: 'group-1', fetchKey: 'room:1' }
    const relinked = { ...ROOM, linkedAt: 2 }

    const deps = dependencies({ prefetchLinkedRooms: vi.fn() })
    await updateWork(LINKED, { ...draftFromWork(LINKED), linkedSources: [relinked, added] }, deps)
    expect(deps.prefetchLinkedRooms).toHaveBeenCalledTimes(1)
    expect(deps.prefetchLinkedRooms).toHaveBeenCalledWith('group-1', [added])

    const unlinkOnly = dependencies({ prefetchLinkedRooms: vi.fn() })
    await updateWork(LINKED, { ...draftFromWork(LINKED), linkedSources: [] }, unlinkOnly)
    await updateWork(LINKED, { ...draftFromWork(LINKED), name: 'Acme v2' }, unlinkOnly)
    expect(unlinkOnly.prefetchLinkedRooms).not.toHaveBeenCalled()

    const refused = dependencies({
      prefetchLinkedRooms: vi.fn(),
      updateProjectGroup: vi.fn(async () => false)
    })
    await updateWork(LINKED, { ...draftFromWork(LINKED), linkedSources: [ROOM, added] }, refused)
    expect(refused.prefetchLinkedRooms).not.toHaveBeenCalled()
  })
})
