import { describe, expect, it } from 'vitest'
import {
  findAutomationFolderWorkspaceOption,
  getAutomationFolderWorkspaceOptions,
  searchAutomationFolderWorkspaceOptions
} from './automation-target-options'
import type { FolderWorkspace, ProjectGroup } from '../../../../shared/types'

function makeFolderWorkspace(overrides: Partial<FolderWorkspace> = {}): FolderWorkspace {
  return {
    id: 'fw-1',
    projectGroupId: 'group-1',
    name: '총괄 비서',
    folderPath: '/vault/비서 목록/총괄 비서',
    linkedTask: null,
    comment: '',
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 1,
    lastActivityAt: 2,
    createdAt: 3,
    updatedAt: 4,
    ...overrides
  }
}

function makeGroup(overrides: Partial<ProjectGroup> = {}): ProjectGroup {
  return {
    id: 'group-1',
    name: '비서',
    createdFrom: 'manual',
    ...overrides
  } as ProjectGroup
}

describe('getAutomationFolderWorkspaceOptions', () => {
  it('labels each folder with the Work it belongs to', () => {
    const options = getAutomationFolderWorkspaceOptions([makeFolderWorkspace()], [makeGroup()])

    expect(options).toEqual([
      {
        folderWorkspace: expect.objectContaining({ id: 'fw-1' }),
        workName: '비서',
        workspaceId: 'folder:fw-1'
      }
    ])
  })

  it('omits folders of scanned groups, which the user never created as Works', () => {
    const options = getAutomationFolderWorkspaceOptions(
      [makeFolderWorkspace()],
      [makeGroup({ createdFrom: 'folder-scan' } as Partial<ProjectGroup>)]
    )

    expect(options).toEqual([])
  })

  it('offers the document folder of an intake-created Work like any other Work', () => {
    const options = getAutomationFolderWorkspaceOptions(
      [makeFolderWorkspace()],
      [makeGroup({ createdFrom: 'intake' })]
    )

    expect(options.map((option) => option.workName)).toEqual(['비서'])
  })

  it('omits archived folders and folders whose group is gone', () => {
    expect(
      getAutomationFolderWorkspaceOptions(
        [makeFolderWorkspace({ isArchived: true })],
        [makeGroup()]
      )
    ).toEqual([])
    expect(getAutomationFolderWorkspaceOptions([makeFolderWorkspace()], [])).toEqual([])
  })
})

describe('searchAutomationFolderWorkspaceOptions', () => {
  const options = getAutomationFolderWorkspaceOptions(
    [
      makeFolderWorkspace(),
      makeFolderWorkspace({
        id: 'fw-2',
        projectGroupId: 'group-2',
        name: 'SBOM 적용',
        folderPath: '/vault/ACME/SBOM 적용'
      })
    ],
    [makeGroup(), makeGroup({ id: 'group-2', name: 'SBOM' })]
  )

  it('matches on folder name, Work name, or path', () => {
    expect(searchAutomationFolderWorkspaceOptions(options, '총괄')).toHaveLength(1)
    expect(searchAutomationFolderWorkspaceOptions(options, 'SBOM')).toHaveLength(1)
    expect(searchAutomationFolderWorkspaceOptions(options, '/vault/ACME')).toHaveLength(1)
  })

  it('returns every option for an empty query', () => {
    expect(searchAutomationFolderWorkspaceOptions(options, '   ')).toHaveLength(2)
  })

  it('finds the selected option by workspace id', () => {
    expect(findAutomationFolderWorkspaceOption(options, 'folder:fw-2')?.workName).toBe('SBOM')
    expect(findAutomationFolderWorkspaceOption(options, null)).toBeNull()
    expect(findAutomationFolderWorkspaceOption(options, 'repo-1::/wt')).toBeNull()
  })
})
