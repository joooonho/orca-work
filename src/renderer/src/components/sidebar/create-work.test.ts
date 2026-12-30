import { describe, expect, it, vi } from 'vitest'
import type { FolderWorkspace, ProjectGroup, Repo, Worktree } from '../../../../shared/types'
import { createWork, type CreateWorkDependencies } from './create-work'
import { EMPTY_WORK_CREATION_DRAFT, type WorkCreationDraft } from './work-creation-draft'
import { renderWorkPmGuide } from '../../../../shared/work-pm-guide'

const GROUP: ProjectGroup = {
  id: 'group-1',
  name: 'Acme chatbot',
  parentPath: null,
  isCollapsed: false,
  createdFrom: 'manual',
  createdAt: 0,
  updatedAt: 0
} as ProjectGroup

function folderWorkspace(): FolderWorkspace {
  return {
    id: 'fw-1',
    projectGroupId: GROUP.id,
    name: 'acme',
    folderPath: '/docs/acme',
    linkedTask: null,
    comment: '',
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 0,
    createdAt: 0,
    updatedAt: 0
  }
}

function dependencies(overrides: Partial<CreateWorkDependencies> = {}): CreateWorkDependencies {
  return {
    createProjectGroup: vi.fn(async () => GROUP),
    createFolderWorkspace: vi.fn(async () => folderWorkspace()),
    repos: [{ id: 'repo-a' }, { id: 'repo-b', worktreeBaseRef: 'origin/main' }] as Repo[],
    worktrees: [
      {
        id: 'repo-a::/main',
        repoId: 'repo-a',
        branch: 'master',
        isMainWorktree: true
      } as Worktree
    ],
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

function draftWith(overrides: Partial<WorkCreationDraft>): WorkCreationDraft {
  return { ...EMPTY_WORK_CREATION_DRAFT, ...overrides }
}

describe('createWork', () => {
  it('creates a Work with no folder and no projects', async () => {
    const deps = dependencies()
    const outcome = await createWork(draftWith({ name: '  Acme chatbot  ' }), deps)

    expect(deps.createProjectGroup).toHaveBeenCalledWith('Acme chatbot')
    expect(deps.createFolderWorkspace).not.toHaveBeenCalled()
    expect(deps.createWorktree).not.toHaveBeenCalled()
    expect(outcome.folderWorkspace).toBeNull()
    expect(outcome.attachedProjectIds).toEqual([])
  })

  it('names the document folder after its own basename and carries the linked task', async () => {
    const deps = dependencies()
    await createWork(
      draftWith({
        name: 'PROJ-1234',
        folderPath: '/docs/acme',
        linkedTask: {
          type: 'issue',
          provider: 'jira',
          number: 0,
          title: 'PROJ-1234 Fix the gateway',
          url: 'https://example.atlassian.net/browse/PROJ-1234',
          jiraIdentifier: 'PROJ-1234'
        }
      }),
      deps
    )

    expect(deps.createFolderWorkspace).toHaveBeenCalledWith({
      projectGroupId: GROUP.id,
      name: 'acme',
      folderPath: '/docs/acme',
      linkedTask: {
        provider: 'jira',
        type: 'issue',
        number: 0,
        title: 'PROJ-1234 Fix the gateway',
        url: 'https://example.atlassian.net/browse/PROJ-1234',
        jiraIdentifier: 'PROJ-1234'
      }
    })
  })

  it('gives every selected project a member worktree on <its base>-<n> and binds it to the Work', async () => {
    const deps = dependencies()
    const outcome = await createWork(
      draftWith({
        name: 'Acme chatbot',
        selectedProjectIds: new Set(['repo-a', 'repo-b'])
      }),
      deps
    )

    expect(deps.createWorktree).toHaveBeenCalledWith('repo-a', 'master-2', 'master')
    expect(deps.createWorktree).toHaveBeenCalledWith('repo-b', 'main-2', 'origin/main')
    expect(deps.bindWorktreeToWork).toHaveBeenCalledWith('repo-a::/wt/master-2', GROUP.id)
    expect(outcome.attachedProjectIds.sort()).toEqual(['repo-a', 'repo-b'])
    expect(outcome.failedProjects).toEqual([])
  })

  it('names a Work with any title the same way — the name carries no slug', async () => {
    const deps = dependencies({
      createProjectGroup: vi.fn(async () => ({ ...GROUP, name: '에이크미 챗봇' }))
    })
    await createWork(
      draftWith({ name: '에이크미 챗봇', selectedProjectIds: new Set(['repo-a']) }),
      deps
    )
    expect(deps.createWorktree).toHaveBeenCalledWith('repo-a', 'master-2', 'master')
  })

  it('reports the projects whose worktree could not be created instead of failing the whole Work', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const deps = dependencies({
      defaultBranchByRepoId: new Map(),
      createWorktree: vi.fn(async (projectId: string, branch: string) => {
        if (projectId === 'repo-b') {
          throw new Error('no base ref')
        }
        return {
          id: `${projectId}::/wt`,
          repoId: projectId,
          branch
        } as Worktree
      })
    })
    const outcome = await createWork(
      draftWith({
        name: 'Work',
        selectedProjectIds: new Set(['repo-a', 'repo-b'])
      }),
      deps
    )

    expect(outcome.attachedProjectIds).toEqual(['repo-a'])
    expect(outcome.failedProjects).toEqual([
      { projectId: 'repo-b', reason: 'worktree_create_failed' }
    ])
    expect(outcome.failedProjectIds).toEqual(['repo-b'])
  })

  it('throws when the group itself cannot be created', async () => {
    const deps = dependencies({ createProjectGroup: vi.fn(async () => null) })
    await expect(createWork(draftWith({ name: 'Work' }), deps)).rejects.toThrow(
      'project_group_create_failed'
    )
    expect(deps.createFolderWorkspace).not.toHaveBeenCalled()
  })

  it('propagates a folder-create failure so the caller can show the path error', async () => {
    const deps = dependencies({
      createFolderWorkspace: vi.fn(async () => {
        throw new Error('folder_workspace_path_missing:/docs/acme')
      })
    })
    await expect(
      createWork(draftWith({ name: 'Work', folderPath: '/docs/acme' }), deps)
    ).rejects.toThrow('folder_workspace_path_missing:/docs/acme')
  })

  it('writes the PM guide into the primary folder and skips it when unchecked', async () => {
    const deps = dependencies()
    const outcome = await createWork(
      draftWith({
        name: 'Acme',
        folderPath: '/docs/acme',
        createPmGuide: true
      }),
      deps
    )
    expect(deps.writePmGuide).toHaveBeenCalledWith(
      expect.objectContaining({
        folderPath: '/docs/acme',
        content: expect.stringContaining(GROUP.id)
      })
    )
    expect(outcome.pmGuide).toBe('written')

    const quiet = dependencies()
    const quietOutcome = await createWork(
      draftWith({
        name: 'Acme',
        folderPath: '/docs/acme',
        createPmGuide: false
      }),
      quiet
    )
    expect(quiet.writePmGuide).not.toHaveBeenCalled()
    expect(quietOutcome.pmGuide).toBeNull()
  })

  it('writes exactly the shared render, which an intake accept writes too', async () => {
    const deps = dependencies()
    await createWork(draftWith({ name: '  Acme  ', folderPath: '/docs/acme' }), deps)
    expect(deps.writePmGuide).toHaveBeenCalledWith({
      folderPath: '/docs/acme',
      connectionId: null,
      content: renderWorkPmGuide({
        workName: 'Acme',
        groupId: GROUP.id,
        referenceFolderPaths: []
      })
    })
  })

  it('never writes a guide without a primary folder', async () => {
    const deps = dependencies()
    const outcome = await createWork(draftWith({ name: 'Acme', createPmGuide: true }), deps)
    expect(deps.writePmGuide).not.toHaveBeenCalled()
    expect(outcome.pmGuide).toBeNull()
  })

  it('stores reference folders on the group and lists them in the guide', async () => {
    const deps = dependencies()
    const outcome = await createWork(
      draftWith({
        name: 'Acme',
        folderPath: '/docs/acme',
        referenceFolderPaths: ['/docs/shared', '/docs/infra']
      }),
      deps
    )
    expect(deps.updateProjectGroup).toHaveBeenCalledWith(GROUP.id, {
      referenceFolderPaths: ['/docs/shared', '/docs/infra']
    })
    expect(outcome.referenceFoldersSaved).toBe(true)
    expect(deps.writePmGuide).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.stringContaining('/docs/infra')
      })
    )
  })

  it('sends the schedule in the same group update as the reference folders', async () => {
    const deps = dependencies()
    await createWork(
      draftWith({ name: 'Acme', startDate: '2026-09-01', dueDate: '2026-09-30' }),
      deps
    )
    expect(deps.updateProjectGroup).toHaveBeenCalledTimes(1)
    expect(deps.updateProjectGroup).toHaveBeenCalledWith(GROUP.id, {
      startDate: '2026-09-01',
      dueDate: '2026-09-30'
    })
  })

  it('stores the chosen color with the same group update', async () => {
    const deps = dependencies()
    await createWork(draftWith({ name: 'Acme', color: '#ef4444' }), deps)
    expect(deps.updateProjectGroup).toHaveBeenCalledWith(GROUP.id, { color: '#ef4444' })
  })

  it('stores the chosen icon with the same group update', async () => {
    const deps = dependencies()
    await createWork(draftWith({ name: 'Acme', icon: { type: 'emoji', emoji: '📈' } }), deps)
    expect(deps.updateProjectGroup).toHaveBeenCalledWith(GROUP.id, {
      icon: { type: 'emoji', emoji: '📈' }
    })
  })

  it('stores linked sources with the same group update', async () => {
    const deps = dependencies()
    const room = {
      connectorId: 'portal-connector',
      source: 'messenger',
      kind: 'direct',
      ref: 'direct-2291',
      label: '김민수',
      fetchKey: 'buddy:1234',
      allowDirectSend: false,
      linkedAt: 1
    } as const
    await createWork(draftWith({ name: 'Acme', color: '#ef4444', linkedSources: [room] }), deps)
    expect(deps.updateProjectGroup).toHaveBeenCalledTimes(1)
    expect(deps.updateProjectGroup).toHaveBeenCalledWith(GROUP.id, {
      color: '#ef4444',
      linkedSources: [room]
    })
  })

  it('prefetches the linked rooms only once the update that links them is saved', async () => {
    const room = {
      connectorId: 'portal-connector',
      source: 'messenger',
      kind: 'group',
      ref: 'group-88123',
      label: 'TF',
      fetchKey: 'room:5678',
      allowDirectSend: false,
      linkedAt: 1
    } as const
    const saved = dependencies({ prefetchLinkedRooms: vi.fn() })
    await createWork(draftWith({ name: 'Acme', linkedSources: [room] }), saved)
    expect(saved.prefetchLinkedRooms).toHaveBeenCalledWith(GROUP.id, [room])

    const refused = dependencies({
      prefetchLinkedRooms: vi.fn(),
      updateProjectGroup: vi.fn(async () => false)
    })
    await createWork(draftWith({ name: 'Acme', linkedSources: [room] }), refused)
    expect(refused.prefetchLinkedRooms).not.toHaveBeenCalled()

    const none = dependencies({ prefetchLinkedRooms: vi.fn() })
    await createWork(draftWith({ name: 'Acme', color: '#ef4444' }), none)
    expect(none.prefetchLinkedRooms).not.toHaveBeenCalled()
  })

  it('skips the group update when there are no reference folders', async () => {
    const deps = dependencies()
    await createWork(draftWith({ name: 'Acme' }), deps)
    expect(deps.updateProjectGroup).not.toHaveBeenCalled()
  })
})
