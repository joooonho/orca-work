import { describe, expect, it, vi } from 'vitest'
import type { FolderWorkspace, ProjectGroup } from '../../../../shared/types'
import type { FolderWorkspacePathStatus } from '../../../../shared/folder-workspace-path-status'
import {
  canSubmitAutomationWork,
  createAutomationWork,
  getAutomationWorkBlocker,
  resolveAutomationWorkName,
  toAutomationFolderWorkspaceOption,
  type AutomationWorkDraft
} from './automation-work-creation'

function status(overrides: Partial<FolderWorkspacePathStatus> = {}): FolderWorkspacePathStatus {
  return {
    path: '/docs/notes',
    exists: true,
    isDirectory: true,
    isGitRepo: false,
    isInsideGitRepo: false,
    ...overrides
  } as FolderWorkspacePathStatus
}

function draft(overrides: Partial<AutomationWorkDraft> = {}): AutomationWorkDraft {
  return { name: '', folderPath: '/docs/notes', status: status(), ...overrides }
}

const GROUP = { id: 'g1', name: 'Assistant' } as ProjectGroup
const FOLDER = { id: 'fw1', name: 'notes', projectGroupId: 'g1' } as FolderWorkspace

describe('getAutomationWorkBlocker', () => {
  it('requires a folder, unlike a Work created from the sidebar', () => {
    expect(getAutomationWorkBlocker(draft({ folderPath: '  ', status: null }))).toBe(
      'folder-required'
    )
  })

  it('blocks until the typed path has been verified', () => {
    expect(getAutomationWorkBlocker(draft({ status: null }))).toBe('folder-path-unchecked')
  })

  it('blocks a status left over from a different path', () => {
    expect(getAutomationWorkBlocker(draft({ status: status({ path: '/other' }) }))).toBe(
      'folder-path-unchecked'
    )
  })

  it('blocks a path that does not exist', () => {
    expect(getAutomationWorkBlocker(draft({ status: status({ exists: false }) }))).toBe(
      'folder-path-unusable'
    )
  })

  it('accepts a verified folder', () => {
    expect(getAutomationWorkBlocker(draft())).toBeNull()
    expect(canSubmitAutomationWork(draft())).toBe(true)
  })
})

describe('resolveAutomationWorkName', () => {
  it('falls back to the folder basename', () => {
    expect(resolveAutomationWorkName(draft())).toBe('notes')
  })

  it('prefers what the user typed', () => {
    expect(resolveAutomationWorkName(draft({ name: '  비서  ' }))).toBe('비서')
  })
})

describe('toAutomationFolderWorkspaceOption', () => {
  it('labels the folder with its Work and keys it for the picker', () => {
    expect(toAutomationFolderWorkspaceOption(GROUP, FOLDER)).toEqual({
      folderWorkspace: FOLDER,
      workName: 'Assistant',
      workspaceId: 'folder:fw1'
    })
  })
})

describe('createAutomationWork', () => {
  it('creates the group first, then its one document folder', async () => {
    const createProjectGroup = vi.fn().mockResolvedValue(GROUP)
    const createFolderWorkspace = vi.fn().mockResolvedValue(FOLDER)

    const option = await createAutomationWork(draft({ name: 'Assistant' }), {
      createProjectGroup,
      createFolderWorkspace
    })

    expect(createProjectGroup).toHaveBeenCalledWith('Assistant')
    expect(createFolderWorkspace).toHaveBeenCalledWith({
      projectGroupId: 'g1',
      name: 'notes',
      folderPath: '/docs/notes'
    })
    expect(option.workspaceId).toBe('folder:fw1')
  })

  it('keeps the group when the folder fails, so the user can finish it by hand', async () => {
    const createProjectGroup = vi.fn().mockResolvedValue(GROUP)
    const createFolderWorkspace = vi.fn().mockRejectedValue(new Error('nope'))

    await expect(
      createAutomationWork(draft(), { createProjectGroup, createFolderWorkspace })
    ).rejects.toThrow('nope')
    expect(createProjectGroup).toHaveBeenCalledOnce()
  })

  it('does not reach the folder when the group cannot be made', async () => {
    const createFolderWorkspace = vi.fn()
    await expect(
      createAutomationWork(draft(), {
        createProjectGroup: vi.fn().mockResolvedValue(null),
        createFolderWorkspace
      })
    ).rejects.toThrow('project_group_create_failed')
    expect(createFolderWorkspace).not.toHaveBeenCalled()
  })
})
