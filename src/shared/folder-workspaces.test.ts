import { describe, expect, it } from 'vitest'
import { normalizeFolderWorkspaces } from './folder-workspaces'
import type { ProjectGroup } from './types'

function group(overrides: Partial<ProjectGroup>): ProjectGroup {
  return {
    id: 'g',
    name: 'g',
    parentPath: null,
    parentGroupId: null,
    createdFrom: 'manual',
    tabOrder: 0,
    isCollapsed: false,
    color: null,
    createdAt: 0,
    updatedAt: 0,
    ...overrides
  }
}

describe('normalizeFolderWorkspaces', () => {
  it('keeps a document folder whose group has no parentPath (a Work)', () => {
    const work = group({ id: 'work', parentPath: null })
    const result = normalizeFolderWorkspaces(
      [{ id: 'fw', projectGroupId: 'work', folderPath: '/docs/acme', name: 'docs' }],
      [work]
    )
    expect(result.map((entry) => entry.folderPath)).toEqual(['/docs/acme'])
  })

  it('still drops a workspace with neither its own path nor a group parentPath', () => {
    const work = group({ id: 'work', parentPath: null })
    expect(normalizeFolderWorkspaces([{ id: 'fw', projectGroupId: 'work' }], [work])).toEqual([])
  })

  it('falls back to the group parentPath for folder-backed groups', () => {
    const folderGroup = group({ id: 'fg', parentPath: '/repos/all', createdFrom: 'manual' })
    const result = normalizeFolderWorkspaces([{ id: 'fw', projectGroupId: 'fg' }], [folderGroup])
    expect(result[0]?.folderPath).toBe('/repos/all')
  })

  it('drops workspaces whose group no longer exists', () => {
    expect(
      normalizeFolderWorkspaces([{ id: 'fw', projectGroupId: 'gone', folderPath: '/x' }], [])
    ).toEqual([])
  })
})
