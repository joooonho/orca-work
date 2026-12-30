import { describe, expect, it } from 'vitest'
import type { FolderWorkspace } from '../../../../shared/types'
import {
  buildWorkFolderTerminalCleanupPlan,
  selectWorkFolderWorkspaceIds
} from './work-folder-terminal-cleanup'

function folderWorkspace(id: string, projectGroupId: string): FolderWorkspace {
  return {
    id,
    projectGroupId,
    name: id,
    folderPath: `/docs/${id}`,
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

describe('selectWorkFolderWorkspaceIds', () => {
  it('picks only the folder workspaces owned by the given groups', () => {
    const workspaces = [
      folderWorkspace('fw1', 'group-a'),
      folderWorkspace('fw2', 'group-b'),
      folderWorkspace('fw3', 'group-a')
    ]
    expect(selectWorkFolderWorkspaceIds(workspaces, new Set(['group-a']))).toEqual(['fw1', 'fw3'])
  })

  it('returns nothing when the Work has no document folder', () => {
    expect(selectWorkFolderWorkspaceIds([], new Set(['group-a']))).toEqual([])
  })
})

describe('buildWorkFolderTerminalCleanupPlan', () => {
  it('collects the folder workspace keys, tabs, and local PTYs to kill', () => {
    const plan = buildWorkFolderTerminalCleanupPlan(
      {
        tabsByWorktree: {
          'folder:fw1': [{ id: 'tab-1' }, { id: 'tab-2' }],
          'folder:fw2': [{ id: 'tab-3' }],
          'worktree:unrelated': [{ id: 'tab-9' }]
        },
        ptyIdsByTabId: {
          'tab-1': ['pty-1', 'pty-2'],
          'tab-2': ['pty-3'],
          'tab-3': ['pty-4'],
          'tab-9': ['pty-99']
        }
      },
      ['fw1', 'fw2']
    )
    expect(plan.workspaceKeys).toEqual(['folder:fw1', 'folder:fw2'])
    expect(plan.tabIds).toEqual(['tab-1', 'tab-2', 'tab-3'])
    expect(plan.localPtyIds).toEqual(['pty-1', 'pty-2', 'pty-3', 'pty-4'])
  })

  it('leaves remote PTYs to the runtime host', () => {
    const plan = buildWorkFolderTerminalCleanupPlan(
      {
        tabsByWorktree: { 'folder:fw1': [{ id: 'tab-1' }] },
        ptyIdsByTabId: { 'tab-1': ['remote:pty-1', 'pty-2'] }
      },
      ['fw1']
    )
    expect(plan.localPtyIds).toEqual(['pty-2'])
    // Why: the workspace key must still be purged so the renderer drops the remote tab's state.
    expect(plan.workspaceKeys).toEqual(['folder:fw1'])
  })

  it('still purges a folder workspace that has no terminals', () => {
    const plan = buildWorkFolderTerminalCleanupPlan({ tabsByWorktree: {}, ptyIdsByTabId: {} }, [
      'fw1'
    ])
    expect(plan.workspaceKeys).toEqual(['folder:fw1'])
    expect(plan.tabIds).toEqual([])
    expect(plan.localPtyIds).toEqual([])
  })

  it('deduplicates repeated ids', () => {
    const plan = buildWorkFolderTerminalCleanupPlan(
      {
        tabsByWorktree: { 'folder:fw1': [{ id: 'tab-1' }, { id: 'tab-2' }] },
        ptyIdsByTabId: { 'tab-1': ['pty-1'], 'tab-2': ['pty-1'] }
      },
      ['fw1', 'fw1']
    )
    expect(plan.workspaceKeys).toEqual(['folder:fw1'])
    expect(plan.localPtyIds).toEqual(['pty-1'])
  })
})
