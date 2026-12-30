import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestStore } from './store-test-helpers'
import type { FolderWorkspace, ProjectGroup, Repo } from '../../../../shared/types'
import { folderWorkspaceKey } from '../../../../shared/workspace-scope'

const projectGroup: ProjectGroup = {
  id: 'group-1',
  name: 'Acme chatbot',
  parentPath: null,
  parentGroupId: null,
  createdFrom: 'manual',
  tabOrder: 0,
  isCollapsed: false,
  color: null,
  createdAt: 1,
  updatedAt: 1
}

const folderWorkspace: FolderWorkspace = {
  id: 'fw-1',
  projectGroupId: projectGroup.id,
  name: 'acme docs',
  folderPath: '/docs/acme',
  linkedTask: null,
  comment: '',
  isArchived: false,
  isUnread: false,
  isPinned: false,
  sortOrder: 0,
  lastActivityAt: 0,
  createdAt: 1,
  updatedAt: 1
}

const groupedRepo: Repo = {
  id: 'repo-1',
  path: '/code/gateway',
  displayName: 'gateway',
  badgeColor: '#111',
  addedAt: 1,
  projectGroupId: projectGroup.id
}

const ptyKill = vi.fn()
const projectGroupsDelete = vi.fn()

const FOLDER_KEY = folderWorkspaceKey(folderWorkspace.id)

beforeEach(() => {
  ptyKill.mockReset()
  projectGroupsDelete.mockReset()
  projectGroupsDelete.mockResolvedValue(true)
  vi.stubGlobal('window', {
    api: {
      pty: { kill: ptyKill },
      projectGroups: { delete: projectGroupsDelete }
    }
  })
})

function seedStore(): ReturnType<typeof createTestStore> {
  const store = createTestStore()
  store.setState({
    projectGroups: [projectGroup],
    folderWorkspaces: [folderWorkspace],
    repos: [groupedRepo],
    tabsByWorktree: {
      [FOLDER_KEY]: [{ id: 'tab-1' }, { id: 'tab-2' }],
      'worktree:other': [{ id: 'tab-9' }]
    },
    ptyIdsByTabId: {
      'tab-1': ['pty-1'],
      'tab-2': ['pty-2', 'remote:pty-3'],
      'tab-9': ['pty-9']
    }
  } as never)
  return store
}

describe('deleteWorkWithFolderTerminals', () => {
  it('kills the document folder terminals that projectGroup.delete leaves running', async () => {
    const store = seedStore()

    await expect(store.getState().deleteWorkWithFolderTerminals(projectGroup.id)).resolves.toBe(
      true
    )

    expect(projectGroupsDelete).toHaveBeenCalledWith({ groupId: projectGroup.id })
    expect(ptyKill).toHaveBeenCalledWith('pty-1')
    expect(ptyKill).toHaveBeenCalledWith('pty-2')
    // Why: remote PTYs belong to the runtime host, not this renderer.
    expect(ptyKill).not.toHaveBeenCalledWith('remote:pty-3')
    // Why: an unrelated worktree's terminal must survive the Work delete.
    expect(ptyKill).not.toHaveBeenCalledWith('pty-9')
  })

  it('purges the folder workspace terminal state and keeps the repo', async () => {
    const store = seedStore()

    await store.getState().deleteWorkWithFolderTerminals(projectGroup.id)

    const state = store.getState()
    expect(state.projectGroups).toEqual([])
    expect(state.folderWorkspaces).toEqual([])
    expect(state.tabsByWorktree[FOLDER_KEY]).toBeUndefined()
    expect(state.tabsByWorktree['worktree:other']).toEqual([{ id: 'tab-9' }])
    // Why: deleting a Work detaches its projects but never removes them.
    expect(state.repos.map((repo) => repo.id)).toEqual([groupedRepo.id])
    expect(state.repos[0]?.projectGroupId).toBeNull()
  })

  it('leaves the terminals alone when the group delete fails', async () => {
    projectGroupsDelete.mockResolvedValue(false)
    const store = seedStore()

    await expect(store.getState().deleteWorkWithFolderTerminals(projectGroup.id)).resolves.toBe(
      false
    )

    expect(ptyKill).not.toHaveBeenCalled()
    expect(store.getState().tabsByWorktree[FOLDER_KEY]).toEqual([{ id: 'tab-1' }, { id: 'tab-2' }])
    expect(store.getState().projectGroups).toEqual([projectGroup])
  })

  it('succeeds for a Work that never had a document folder', async () => {
    const store = createTestStore()
    store.setState({
      projectGroups: [projectGroup],
      folderWorkspaces: [],
      repos: [],
      tabsByWorktree: {},
      ptyIdsByTabId: {}
    } as never)

    await expect(store.getState().deleteWorkWithFolderTerminals(projectGroup.id)).resolves.toBe(
      true
    )
    expect(ptyKill).not.toHaveBeenCalled()
  })
})
