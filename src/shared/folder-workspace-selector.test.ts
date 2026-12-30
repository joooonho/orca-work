import { describe, expect, it } from 'vitest'
import {
  findFolderWorkspaceBySelector,
  getFolderWorkspaceIdFromWorkspaceId,
  isFolderWorkspaceRepoId,
  isFolderWorkspaceWorkspaceId
} from './folder-workspace-selector'
import type { FolderWorkspace } from './types'

function makeFolderWorkspace(overrides: Partial<FolderWorkspace> = {}): FolderWorkspace {
  return {
    ...overrides,
    id: overrides.id ?? 'folder-workspace-1',
    projectGroupId: overrides.projectGroupId ?? 'group-1',
    name: overrides.name ?? '비서',
    folderPath: overrides.folderPath ?? '/docs/assistant',
    linkedTask: overrides.linkedTask ?? null,
    comment: overrides.comment ?? '',
    isArchived: overrides.isArchived ?? false,
    isUnread: overrides.isUnread ?? false,
    isPinned: overrides.isPinned ?? false,
    sortOrder: overrides.sortOrder ?? 1,
    lastActivityAt: overrides.lastActivityAt ?? 2,
    createdAt: overrides.createdAt ?? 3,
    updatedAt: overrides.updatedAt ?? 4
  }
}

describe('findFolderWorkspaceBySelector', () => {
  const workspaces = [
    makeFolderWorkspace(),
    makeFolderWorkspace({ id: 'folder-workspace-2', name: '기획', folderPath: '/docs/plan' })
  ]

  it('matches the id selector in both prefixed and bare uuid form', () => {
    expect(findFolderWorkspaceBySelector(workspaces, 'id:folder:folder-workspace-1')).toEqual([
      workspaces[0]
    ])
    expect(findFolderWorkspaceBySelector(workspaces, 'id:folder-workspace-1')).toEqual([
      workspaces[0]
    ])
  })

  it('matches name and path selectors', () => {
    expect(findFolderWorkspaceBySelector(workspaces, 'name:기획')).toEqual([workspaces[1]])
    expect(findFolderWorkspaceBySelector(workspaces, 'path:/docs/assistant')).toEqual([
      workspaces[0]
    ])
  })

  it('normalizes trailing separators when comparing paths', () => {
    expect(findFolderWorkspaceBySelector(workspaces, 'path:/docs/assistant/')).toEqual([
      workspaces[0]
    ])
  })

  it('matches a bare selector by id or path but not by name', () => {
    expect(findFolderWorkspaceBySelector(workspaces, 'folder:folder-workspace-2')).toEqual([
      workspaces[1]
    ])
    expect(findFolderWorkspaceBySelector(workspaces, '/docs/plan')).toEqual([workspaces[1]])
    expect(findFolderWorkspaceBySelector(workspaces, '기획')).toEqual([])
  })

  it('never matches git-only selectors', () => {
    expect(findFolderWorkspaceBySelector(workspaces, 'branch:main')).toEqual([])
    expect(findFolderWorkspaceBySelector(workspaces, 'issue:42')).toEqual([])
  })

  it('returns every match so callers can report ambiguity', () => {
    const duplicates = [makeFolderWorkspace(), makeFolderWorkspace({ id: 'folder-workspace-3' })]
    expect(findFolderWorkspaceBySelector(duplicates, 'name:비서')).toHaveLength(2)
  })
})

describe('workspace id helpers', () => {
  it('recognizes folder workspace ids', () => {
    expect(isFolderWorkspaceWorkspaceId('folder:abc')).toBe(true)
    expect(isFolderWorkspaceWorkspaceId('repo-1::/path/to/worktree')).toBe(false)
    expect(isFolderWorkspaceWorkspaceId(null)).toBe(false)
  })

  it('extracts the folder workspace id', () => {
    expect(getFolderWorkspaceIdFromWorkspaceId('folder:abc')).toBe('abc')
    expect(getFolderWorkspaceIdFromWorkspaceId('repo-1::/path')).toBeNull()
  })

  it('recognizes the synthetic folder workspace repo id', () => {
    expect(isFolderWorkspaceRepoId('folder-workspace:group-1')).toBe(true)
    expect(isFolderWorkspaceRepoId('repo:group-1')).toBe(false)
  })
})
