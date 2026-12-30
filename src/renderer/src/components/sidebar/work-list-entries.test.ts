import { describe, expect, it } from 'vitest'
import type { FolderWorkspace, ProjectGroup, Worktree } from '../../../../shared/types'
import { isWorkGroup } from '../../../../shared/project-groups'
import { selectWorkListEntries } from './work-list-entries'

function makeGroup(overrides: Partial<ProjectGroup> & { id: string }): ProjectGroup {
  return {
    name: overrides.id,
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

function makeFolder(
  overrides: Partial<FolderWorkspace> & { id: string; projectGroupId: string }
): FolderWorkspace {
  return {
    name: overrides.id,
    folderPath: `/docs/${overrides.id}`,
    linkedTask: null,
    comment: '',
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 0,
    createdAt: 0,
    updatedAt: 0,
    ...overrides
  }
}

function makeMember(id: string, repoId: string, projectGroupId: string | null): Worktree {
  return { id, repoId, projectGroupId } as unknown as Worktree
}

describe('isWorkGroup', () => {
  it('counts manual and intake-created groups as Works', () => {
    expect(isWorkGroup(makeGroup({ id: 'a', createdFrom: 'manual' }))).toBe(true)
    // Intake Works are created for the user; hiding them would lose them silently (doc 22 §5-3 trap 1).
    expect(isWorkGroup(makeGroup({ id: 'd', createdFrom: 'intake' }))).toBe(true)
    // Folder-scan groups are directories Orca imported, not Works the user made.
    expect(isWorkGroup(makeGroup({ id: 'b', createdFrom: 'folder-scan' }))).toBe(false)
    expect(isWorkGroup(makeGroup({ id: 'c', createdFrom: 'migration' }))).toBe(false)
  })
})

describe('selectWorkListEntries', () => {
  it('leaves folder-scan groups out of the Work list', () => {
    const entries = selectWorkListEntries({
      projectGroups: [
        makeGroup({ id: 'work' }),
        makeGroup({ id: 'scanned', createdFrom: 'folder-scan' })
      ],
      folderWorkspaces: [],
      worktrees: []
    })

    expect(entries.map((entry) => entry.group.id)).toEqual(['work'])
  })

  it('lists an intake-created Work with the pending status it was created with', () => {
    const entries = selectWorkListEntries({
      projectGroups: [makeGroup({ id: 'intake', createdFrom: 'intake', status: 'pending' })],
      folderWorkspaces: [],
      worktrees: []
    })

    expect(entries.map((entry) => [entry.group.id, entry.status])).toEqual([['intake', 'pending']])
  })

  it('counts the projects whose worktrees are members, once per project', () => {
    const entries = selectWorkListEntries({
      projectGroups: [makeGroup({ id: 'w1' }), makeGroup({ id: 'w2' })],
      folderWorkspaces: [],
      worktrees: [
        makeMember('r1::/a', 'r1', 'w1'),
        makeMember('r1::/b', 'r1', 'w1'),
        makeMember('r2::/c', 'r2', 'w1'),
        makeMember('r3::/d', 'r3', 'w2'),
        makeMember('r4::/e', 'r4', null)
      ]
    })

    expect(entries.find((e) => e.group.id === 'w1')?.projectCount).toBe(2)
    expect(entries.find((e) => e.group.id === 'w2')?.projectCount).toBe(1)
  })

  it('surfaces the document folder and linked task', () => {
    const entries = selectWorkListEntries({
      projectGroups: [makeGroup({ id: 'w1' })],
      folderWorkspaces: [
        makeFolder({
          id: 'f1',
          projectGroupId: 'w1',
          folderPath: '/docs/acme',
          linkedTask: {
            provider: 'jira',
            type: 'issue',
            number: 0,
            title: 'ACME-1 chatbot',
            url: 'https://example.invalid/ACME-1',
            jiraIdentifier: 'ACME-1'
          }
        })
      ],
      worktrees: []
    })

    expect(entries[0]?.documentFolderPath).toBe('/docs/acme')
    expect(entries[0]?.linkedTaskTitle).toBe('ACME-1 chatbot')
  })

  it('keeps the folder Work creation attached when later folders are added', () => {
    const entries = selectWorkListEntries({
      projectGroups: [makeGroup({ id: 'w1' })],
      folderWorkspaces: [
        makeFolder({ id: 'later', projectGroupId: 'w1', folderPath: '/docs/later', createdAt: 50 }),
        makeFolder({ id: 'first', projectGroupId: 'w1', folderPath: '/docs/first', createdAt: 10 })
      ],
      worktrees: []
    })

    expect(entries[0]?.documentFolderPath).toBe('/docs/first')
  })

  it('reports a Work with no slots filled rather than hiding it', () => {
    const entries = selectWorkListEntries({
      projectGroups: [makeGroup({ id: 'empty' })],
      folderWorkspaces: [],
      worktrees: []
    })

    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      projectCount: 0,
      documentFolderPath: null,
      linkedTaskTitle: null
    })
  })

  it('derives the due state from the injected today', () => {
    const entries = selectWorkListEntries({
      projectGroups: [
        makeGroup({ id: 'late', dueDate: '2026-09-07' }),
        makeGroup({ id: 'soon', dueDate: '2026-09-12' }),
        makeGroup({ id: 'undated' })
      ],
      folderWorkspaces: [],
      worktrees: [],
      today: '2026-09-10'
    })
    const byId = new Map(entries.map((entry) => [entry.group.id, entry.dueState]))
    expect(byId.get('late')).toEqual({ kind: 'overdue', days: 3 })
    expect(byId.get('soon')).toEqual({ kind: 'upcoming', days: 2 })
    expect(byId.get('undated')).toEqual({ kind: 'none' })
  })

  it('lists the newest Work first', () => {
    const entries = selectWorkListEntries({
      projectGroups: [
        makeGroup({ id: 'old', createdAt: 100 }),
        makeGroup({ id: 'new', createdAt: 300 }),
        makeGroup({ id: 'mid', createdAt: 200 })
      ],
      folderWorkspaces: [],
      worktrees: []
    })

    expect(entries.map((entry) => entry.group.id)).toEqual(['new', 'mid', 'old'])
  })
})
