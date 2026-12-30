import { describe, expect, it } from 'vitest'
import { getAutomationSaveBlocker } from './automation-save-required-fields'

const FOLDER_ID = 'folder:14718bac-0000-0000-0000-000000000000'

function draft(overrides: Partial<Parameters<typeof getAutomationSaveBlocker>[0]> = {}) {
  return {
    projectId: 'repo1',
    workspaceId: 'repo1::/tmp/a',
    workspaceMode: 'existing' as const,
    prompt: 'Do the thing',
    isExternal: false,
    ...overrides
  }
}

describe('getAutomationSaveBlocker', () => {
  it('accepts a complete draft', () => {
    expect(getAutomationSaveBlocker(draft())).toBeNull()
  })

  it('needs a project', () => {
    expect(getAutomationSaveBlocker(draft({ projectId: '' }))).toBe('project-required')
  })

  it('needs a workspace when one is not created per run', () => {
    expect(getAutomationSaveBlocker(draft({ workspaceId: '' }))).toBe('workspace-required')
  })

  it('needs a prompt for a worktree target, which has no rule file', () => {
    expect(getAutomationSaveBlocker(draft({ prompt: '   ' }))).toBe('prompt-required')
  })

  it('allows an empty prompt for a folder workspace, whose rules live in CLAUDE.md', () => {
    expect(
      getAutomationSaveBlocker(
        draft({ projectId: 'folder-workspace:g1', workspaceId: FOLDER_ID, prompt: '' })
      )
    ).toBeNull()
  })

  it('still needs a prompt when a folder workspace runs through an external manager', () => {
    expect(
      getAutomationSaveBlocker(draft({ workspaceId: FOLDER_ID, prompt: '', isExternal: true }))
    ).toBe('prompt-required')
  })
})
