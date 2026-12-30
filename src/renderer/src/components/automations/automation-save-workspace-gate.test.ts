import { describe, expect, it } from 'vitest'
import { isAutomationWorkspaceSelectable } from './automation-save-workspace-gate'

const WORKTREE_IDS = ['repo1::/tmp/a', 'repo1::/tmp/b']

describe('isAutomationWorkspaceSelectable', () => {
  it('accepts a folder workspace, which is never in the worktree list', () => {
    expect(
      isAutomationWorkspaceSelectable({
        workspaceMode: 'existing',
        workspaceId: 'folder:14718bac-0000-0000-0000-000000000000',
        worktreeIds: WORKTREE_IDS
      })
    ).toBe(true)
  })

  it('accepts a worktree that still exists', () => {
    expect(
      isAutomationWorkspaceSelectable({
        workspaceMode: 'existing',
        workspaceId: 'repo1::/tmp/a',
        worktreeIds: WORKTREE_IDS
      })
    ).toBe(true)
  })

  it('rejects a worktree that is gone', () => {
    expect(
      isAutomationWorkspaceSelectable({
        workspaceMode: 'existing',
        workspaceId: 'repo1::/tmp/gone',
        worktreeIds: WORKTREE_IDS
      })
    ).toBe(false)
  })

  it('does not check anything when a worktree is created per run', () => {
    expect(
      isAutomationWorkspaceSelectable({
        workspaceMode: 'new_per_run',
        workspaceId: '',
        worktreeIds: []
      })
    ).toBe(true)
  })
})
